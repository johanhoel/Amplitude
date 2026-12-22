"""python3 -m unittest discover -s tests   (from the quorum folder)"""

import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from quorum import shamir
from quorum.network import Network, form_group, rekey
from quorum.node import Node, QuorumLost, SendError
from quorum.roster import Roster, RosterError
from quorum.token import FileToken, TokenError, TokenRemoved

PIN = "test-pin-1357"
IDS = list("ABCDEFGHIJ")


class ShamirTest(unittest.TestCase):
    def test_any_k_rebuild(self):
        secret = os.urandom(32)
        shares = shamir.split(secret, 8, 5)
        self.assertEqual(shamir.combine(shares[:5]), secret)
        self.assertEqual(shamir.combine(shares[3:]), secret)
        self.assertEqual(shamir.combine(shares), secret)

    def test_fewer_than_k_do_not(self):
        secret = os.urandom(32)
        self.assertNotEqual(shamir.combine(shamir.split(secret, 8, 5)[:4]), secret)

    def test_bad_parameters(self):
        with self.assertRaises(ValueError):
            shamir.split(b"x", 4, 5)


class Group(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        (self.root / "drawer").mkdir()
        self.log = []
        self.net = Network(log=lambda k, t: self.log.append((k, t)))
        for i in IDS:
            tok = FileToken.init(self.root / "usb" / i, PIN, serial=i)
            tok.unlock(PIN)
            Node(i, tok, self.net)
        form_group(self.net, IDS, "test", 5)

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def unplug(self, *ids):
        for i in ids:
            os.rename(self.root / "usb" / i, self.root / "drawer" / i)
        self.net.heartbeat()

    def plug(self, *ids):
        for i in ids:
            os.rename(self.root / "drawer" / i, self.root / "usb" / i)
            self.net.nodes[i].token.unlock(PIN)
        self.net.heartbeat()

    def send(self, a, b, text):
        self.net.nodes[a].send(b, text)
        self.net.run()

    def inbox(self, i):
        return [t for _, t in self.net.nodes[i].inbox]


class ProtocolTest(Group):
    def test_send(self):
        self.send("A", "B", "hello")
        self.assertEqual(self.inbox("B"), ["hello"])
        for i in IDS:
            if i != "B":
                self.assertEqual(self.inbox(i), [])

    def test_seven_of_ten_still_sends(self):
        self.unplug("H", "I", "J")
        self.send("A", "B", "seven")
        self.assertEqual(self.inbox("B"), ["seven"])

    def test_relays_short_refuses_but_does_not_freeze(self):
        self.unplug("G", "H", "I", "J")   # 6 connected, 4 relays for A -> B
        with self.assertRaises(SendError):
            self.send("A", "B", "x")
        self.assertFalse(self.net.nodes["A"].frozen)

    def test_relay_pulled_in_flight(self):
        self.net.nodes["A"].send("B", "in flight")
        os.rename(self.root / "usb" / "C", self.root / "drawer" / "C")
        os.rename(self.root / "usb" / "D", self.root / "drawer" / "D")
        self.net.run()
        self.assertEqual(self.inbox("B"), ["in flight"])

    def test_below_threshold_freezes_and_stays_frozen(self):
        self.unplug("E", "F", "G", "H", "I", "J")
        with self.assertRaises(QuorumLost):
            self.send("A", "B", "x")
        self.plug("E", "F", "G", "H", "I", "J")
        with self.assertRaises(QuorumLost):
            self.send("A", "B", "x")
        rekey(self.net)
        self.send("A", "B", "after rekey")
        self.assertEqual(self.inbox("B"), ["after rekey"])

    def test_rekey_needs_threshold(self):
        self.unplug("E", "F", "G", "H", "I", "J")
        with self.assertRaises(QuorumLost):
            rekey(self.net)

    def test_rekey_rotates_every_key(self):
        before = {i: self.net.nodes[i].token.enc_public() for i in IDS}
        r = rekey(self.net)
        self.assertEqual(r.epoch, 2)
        for i in IDS:
            self.assertNotEqual(self.net.nodes[i].token.enc_public(), before[i])

    def test_left_out_device_rejoins(self):
        self.unplug("H", "I", "J")
        rekey(self.net)
        self.plug("H", "I", "J")
        self.assertEqual(self.net.nodes["H"].roster.epoch, 2)
        with self.assertRaises(SendError):
            self.send("H", "B", "x")
        rekey(self.net)
        self.send("H", "B", "back")
        self.assertEqual(self.inbox("B"), ["back"])

    def test_old_epoch_packet_rejected(self):
        packets = []
        real = self.net.deliver
        self.net.deliver = lambda s, d, p: (packets.append((d, p)), real(s, d, p))
        self.send("A", "B", "one")
        rekey(self.net)
        for dst, p in list(packets):
            real("?", dst, p)
        self.net.run()
        self.assertEqual(self.inbox("B"), ["one"])

    def test_replay_same_epoch_ignored(self):
        packets = []
        real = self.net.deliver
        self.net.deliver = lambda s, d, p: (packets.append((d, p)), real(s, d, p))
        self.send("A", "B", "one")
        for dst, p in list(packets):
            real("?", dst, p)
        self.net.run()
        self.assertEqual(self.inbox("B"), ["one"])

    def test_tampered_chunk_rejected(self):
        real = self.net.deliver

        def evil(s, d, p):
            if p["type"] == "chunk-fwd":
                p = {**p, "data": bytes([p["data"][0] ^ 1]) + p["data"][1:]}
            real(s, d, p)
        self.net.deliver = evil
        self.send("A", "B", "integrity")
        self.assertEqual(self.inbox("B"), [])

    def test_one_forged_chunk_copy_is_survived(self):
        real = self.net.deliver
        seen = set()

        def evil(s, d, p):
            if p["type"] == "chunk-fwd" and p["index"] not in seen:
                seen.add(p["index"])   # the first copy of every chunk is forged
                p = {**p, "data": bytes([p["data"][0] ^ 1]) + p["data"][1:]}
            real(s, d, p)
        self.net.deliver = evil
        self.send("A", "B", "integrity")
        self.assertEqual(self.inbox("B"), ["integrity"])

    def test_lying_relay_is_survived(self):
        import quorum.node as qn
        real_unseal = qn.unseal
        liar = self.net.nodes["C"].token

        def lying(token, blob, aad, label):
            out = real_unseal(token, blob, aad, label)
            if token is liar and label == qn.LABEL_SHARE:
                out = out[:1] + bytes([out[1] ^ 0xFF]) + out[2:]
            return out
        qn.unseal = lying
        try:
            self.send("A", "B", "robust")
        finally:
            qn.unseal = real_unseal
        self.assertEqual(self.inbox("B"), ["robust"])

    def test_recipient_token_needed(self):
        self.net.nodes["A"].send("B", "x")
        os.rename(self.root / "usb" / "B", self.root / "drawer" / "B")
        self.net.run()
        self.assertEqual(self.inbox("B"), [])


class RosterTest(Group):
    def test_forged_roster_rejected(self):
        old = self.net.current()
        # four members try to write an epoch on their own
        four = {i: old.members[i] for i in "ABCD"}
        bad = Roster("test", 2, 2, four)
        for i in "ABCD":
            bad.signatures[i] = self.net.nodes[i].token.sign(bad.body())
        with self.assertRaises(RosterError):
            bad.verify(old)

    def test_unsigned_member_rejected(self):
        r = self.net.current()
        r2 = Roster(r.group, r.epoch, r.threshold, r.members, dict(r.signatures))
        del r2.signatures["J"]
        with self.assertRaises(RosterError):
            r2.verify()


class TokenTest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_pin_and_removal(self):
        FileToken.init(self.dir / "usb", PIN)
        t = FileToken(self.dir / "usb")
        with self.assertRaises(TokenError):
            t.unlock("wrong-pin")
        t.unlock(PIN)
        t.sign(b"ok")
        os.rename(self.dir / "usb", self.dir / "away")
        with self.assertRaises(TokenRemoved):
            t.sign(b"x")
        os.rename(self.dir / "away", self.dir / "usb")
        with self.assertRaises(TokenError):   # keys were dropped: needs the PIN again
            t.sign(b"x")

    def test_no_private_key_in_clear(self):
        t = FileToken.init(self.dir / "usb", PIN)
        from quorum.crypto import NO_ENC, RAW, RAW_PRIV
        raw = t._sign.private_bytes(RAW, RAW_PRIV, NO_ENC).hex()
        self.assertNotIn(raw, (self.dir / "usb" / "quorum-token.json").read_text())

    def test_refuses_overwrite(self):
        FileToken.init(self.dir / "usb", PIN)
        with self.assertRaises(TokenError):
            FileToken.init(self.dir / "usb", PIN)


if __name__ == "__main__":
    unittest.main()

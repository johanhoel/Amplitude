"""One endpoint: a computer with its hardware token plugged in.

Sending A -> B:
  1. A draws a random 32-byte share secret S and does an X25519 exchange
     with B's encryption key, giving P. The message key is HKDF(S | P).
  2. A encrypts the message (AES-256-GCM) and cuts the ciphertext into
     chunks of random length. Each chunk goes through relays - threshold + 1
     randomly picked relays, so losing relays loses no chunk before it
     loses too many shares anyway.
  3. A splits S with Shamir into one share per online relay, any
     `threshold` of which rebuild S, and encrypts each share to that
     relay's token.
  4. Each relay opens its share with its token (the layer that is
     decrypted in the chain), re-encrypts it to B, signs it and passes it on.
  5. B needs `threshold` shares to rebuild S and its own token to compute
     P. Only then is the message key known, and only at B.

Relays never see the message. All the relays together still cannot read
it, because P needs B's token.
"""

import itertools
import json
import os
import random
from dataclasses import dataclass, field

from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import shamir
from .crypto import canonical, hkdf, seal, sha256, unseal, verify, x25519_pub
from .roster import Roster, RosterError
from .token import TokenError

LABEL_SHARE = b"quorum/share/v1"
LABEL_FWD = b"quorum/fwd/v1"
LABEL_MSG = b"quorum/msg/v1"


class QuorumLost(Exception):
    """Fewer than `threshold` tokens are connected; the epoch needs a rekey."""


class SendError(Exception):
    pass


@dataclass
class Pending:
    header: dict | None = None
    header_bytes: bytes = b""
    shares: dict[str, tuple[int, bytes]] = field(default_factory=dict)
    chunks: dict[int, bytes] = field(default_factory=dict)
    loose: list[tuple[int, bytes]] = field(default_factory=list)  # chunks that came before the header


def message_key(share_secret: bytes, pairwise: bytes, msg_id: str, eph_pub: bytes) -> bytes:
    return hkdf(share_secret + pairwise, LABEL_MSG + msg_id.encode() + eph_pub)


def message_aad(h: dict) -> bytes:
    return canonical({k: h[k] for k in ("group", "epoch", "id", "from", "to")})


class Node:
    def __init__(self, node_id: str, token, net):
        self.id = node_id
        self.token = token
        self.net = net
        self.roster: Roster | None = None
        self.frozen = False
        self.inbox: list[tuple[str, str]] = []
        self.pending: dict[str, Pending] = {}
        self.seen: set[str] = set()
        net.add(self)

    @property
    def online(self) -> bool:
        return self.token.present()

    # ---- group state -------------------------------------------------------

    def install(self, chain: list[Roster]) -> None:
        """Move to the last roster in chain, checking every step from the current one."""
        prev = self.roster
        for r in chain:
            if prev is not None and r.epoch <= prev.epoch:
                continue
            r.verify(prev)
            prev = r
        if prev is self.roster:
            raise RosterError("nothing newer to install")
        self.roster = prev
        self.frozen = False
        self.pending.clear()

    def observe(self, online: set[str], chain: list[Roster] = ()) -> None:
        """Called on every heartbeat with the peers' roster chain.

        A newer epoch is installed if it verifies, which tells a device that
        was away that it was left out. Seeing fewer than threshold tokens
        freezes the epoch for good.
        """
        if self.roster is not None and chain and chain[-1].epoch > self.roster.epoch:
            try:
                self.install([r for r in chain if r.epoch > self.roster.epoch])
                if self.id not in self.roster.members:
                    self.net.log("roster", f"{self.id} learns epoch {self.roster.epoch} exists without it: "
                                           f"waits for the next rekey")
            except RosterError as e:
                self.net.log("reject", f"{self.id} refuses epoch {chain[-1].epoch}: {e}")
        if self.roster is None or self.frozen or self.id not in self.roster.members:
            return
        connected = len(online & self.roster.members.keys())
        if connected < self.roster.threshold:
            self.frozen = True
            self.net.log("freeze", f"{self.id} sees {connected}/{len(self.roster.members)} tokens: "
                                   f"epoch {self.roster.epoch} frozen, rekey required")

    def _check_epoch(self) -> Roster:
        r = self.roster
        if r is None or self.id not in r.members:
            raise SendError(f"{self.id} is not in epoch {r.epoch if r else '-'}: it rejoins at the next rekey")
        if self.frozen:
            raise QuorumLost(f"epoch {r.epoch} is frozen: rekey before sending")
        return r

    # ---- sending -----------------------------------------------------------

    def send(self, to: str, text: str) -> str:
        r = self._check_epoch()
        online = self.net.online_ids()
        if len(online & r.members.keys()) < r.threshold:
            self.observe(online)
            raise QuorumLost(f"only {len(online & r.members.keys())} of {r.threshold} tokens connected")
        if to not in r.members:
            raise SendError(f"{to} is not in epoch {r.epoch}")
        relays = sorted(i for i in r.members if i not in (self.id, to) and i in online)
        if len(relays) < r.threshold:
            raise SendError(f"{len(relays)} relays online, a message needs {r.threshold}")
        random.SystemRandom().shuffle(relays)

        msg_id = os.urandom(12).hex()
        share_secret = os.urandom(32)
        eph = X25519PrivateKey.generate()
        eph_pub = x25519_pub(eph)
        pairwise = eph.exchange(X25519PublicKey.from_public_bytes(r.members[to].enc_pub))
        key = message_key(share_secret, pairwise, msg_id, eph_pub)
        nonce = os.urandom(12)

        h = {"v": 1, "group": r.group, "epoch": r.epoch, "id": msg_id, "from": self.id, "to": to,
             "threshold": r.threshold, "relays": relays, "eph": eph_pub.hex(), "nonce": nonce.hex()}
        ct = AESGCM(key).encrypt(nonce, text.encode(), message_aad(h))
        chunks = _random_cut(ct, len(relays))
        h["chunks"] = [sha256(c) for c in chunks]
        hb = canonical(h)
        sig = self.token.sign(hb)
        # Each chunk goes through as many relays as can be lost while the shares still add up.
        copies = len(relays) - r.threshold + 1

        self.net.log("send", f"{self.id} -> {to}  msg {msg_id[:8]}  {len(text)} B text, "
                             f"{len(ct)} B ciphertext in {len(chunks)} chunks, each via {copies} relay{'s' * (copies > 1)}, "
                             f"key split {r.threshold}-of-{len(relays)} over {' '.join(relays)}")
        for relay, (x, y) in zip(relays, shamir.split(share_secret, len(relays), r.threshold)):
            wrapped = seal(r.members[relay].enc_pub, bytes([x]) + y, hb, LABEL_SHARE)
            self.net.deliver(self.id, relay, {"type": "share", "header": hb, "sig": sig, "blob": wrapped})
        for i, data in enumerate(chunks):
            for relay in random.SystemRandom().sample(relays, copies):
                self.net.deliver(self.id, relay, {"type": "chunk", "id": msg_id, "to": to, "index": i, "data": data})
        return msg_id

    # ---- receiving ---------------------------------------------------------

    def handle(self, src: str, p: dict) -> None:
        kind = p["type"]
        if kind == "chunk":
            # Relay: the chunk is ciphertext, pass it on unread.
            self.net.deliver(self.id, p["to"], {**p, "type": "chunk-fwd", "relay": self.id})
        elif kind == "share":
            self._relay_share(p)
        elif kind == "share-fwd":
            self._collect_share(p)
        elif kind == "chunk-fwd":
            if p["id"] in self.seen:
                return
            pend = self._pending(p["id"])
            pend.loose.append((p["index"], p["data"]))
            self._try_open(p["id"])

    def _header(self, hb: bytes, sig: bytes) -> dict | None:
        h = json.loads(hb)
        r = self.roster
        if r is None or h["group"] != r.group or h["epoch"] != r.epoch:
            self.net.log("reject", f"{self.id} drops msg {h['id'][:8]}: epoch {h['epoch']}, "
                                   f"current is {r.epoch if r else '-'}")
            return None
        if self.frozen:
            self.net.log("reject", f"{self.id} drops msg {h['id'][:8]}: epoch {r.epoch} is frozen")
            return None
        sender = r.members.get(h["from"])
        if sender is None or not verify(sender.sign_pub, sig, hb):
            self.net.log("reject", f"{self.id} drops msg {h['id'][:8]}: bad sender signature")
            return None
        return h

    def _relay_share(self, p: dict) -> None:
        h = self._header(p["header"], p["sig"])
        if h is None or self.id not in h["relays"]:
            return
        try:
            share = unseal(self.token, p["blob"], p["header"], LABEL_SHARE)
        except TokenError as e:
            self.net.log("reject", f"{self.id} cannot open its share: {e}")
            return
        to = self.roster.members[h["to"]]
        blob = seal(to.enc_pub, share, p["header"] + self.id.encode(), LABEL_FWD)
        relay_sig = self.token.sign(p["header"] + self.id.encode() + blob)
        self.net.log("relay", f"{self.id} opened share x={share[0]} with its token, re-sealed it to {h['to']}")
        self.net.deliver(self.id, h["to"], {"type": "share-fwd", "header": p["header"], "sig": p["sig"],
                                           "relay": self.id, "blob": blob, "relay_sig": relay_sig})

    def _collect_share(self, p: dict) -> None:
        h = self._header(p["header"], p["sig"])
        if h is None or h["to"] != self.id or h["id"] in self.seen:
            return
        relay = p["relay"]
        m = self.roster.members.get(relay)
        if relay not in h["relays"] or m is None or \
                not verify(m.sign_pub, p["relay_sig"], p["header"] + relay.encode() + p["blob"]):
            self.net.log("reject", f"{self.id} drops a share claiming to be from {relay}")
            return
        try:
            share = unseal(self.token, p["blob"], p["header"] + relay.encode(), LABEL_FWD)
        except TokenError as e:
            self.net.log("reject", f"{self.id} cannot open a share: {e}")
            return
        pend = self._pending(h["id"])
        pend.header, pend.header_bytes = h, p["header"]
        pend.shares[relay] = (share[0], share[1:])
        self._try_open(h["id"])

    def _pending(self, msg_id: str) -> Pending:
        return self.pending.setdefault(msg_id, Pending())

    def _try_open(self, msg_id: str) -> None:
        pend = self.pending.get(msg_id)
        if pend is None or pend.header is None:
            return
        h = pend.header
        # A chunk counts only if it matches the hash the sender signed for that slot.
        for i, data in pend.loose:
            if 0 <= i < len(h["chunks"]) and sha256(data) == h["chunks"][i]:
                pend.chunks[i] = data
            elif i not in pend.chunks:
                self.net.log("reject", f"{self.id}: chunk {i} of msg {msg_id[:8]} does not match its signed hash")
        pend.loose.clear()
        if len(pend.chunks) < len(h["chunks"]) or len(pend.shares) < h["threshold"]:
            return
        ct = b"".join(pend.chunks[i] for i in range(len(h["chunks"])))
        try:
            pairwise = self.token.dh(bytes.fromhex(h["eph"]))
        except TokenError as e:
            self.net.log("reject", f"{self.id} cannot read msg {msg_id[:8]}: {e}")
            return
        text = _open_with_shares(ct, h, list(pend.shares.values()), pairwise)
        if text is None:
            # a bad share from some relay: wait for more shares
            return
        del self.pending[msg_id]
        self.seen.add(msg_id)
        self.inbox.append((h["from"], text))
        self.net.log("open", f"{self.id} rebuilt the key from {len(pend.shares)} shares "
                             f"({' '.join(sorted(pend.shares))}) + its own token: \"{text}\"")


def _open_with_shares(ct: bytes, h: dict, shares: list, pairwise: bytes) -> str | None:
    """Try every threshold-sized subset, so one relay handing over a bad share cannot block the message."""
    eph = bytes.fromhex(h["eph"])
    nonce = bytes.fromhex(h["nonce"])
    for subset in itertools.combinations(shares, h["threshold"]):
        key = message_key(shamir.combine(list(subset)), pairwise, h["id"], eph)
        try:
            return AESGCM(key).decrypt(nonce, ct, message_aad(h)).decode()
        except Exception:
            continue
    return None


def _random_cut(data: bytes, max_pieces: int) -> list[bytes]:
    rng = random.SystemRandom()
    pieces = max(2, min(max_pieces, len(data) // 4, rng.randint(3, 8)))
    cuts = sorted(rng.sample(range(1, len(data)), pieces - 1))
    return [data[a:b] for a, b in zip([0, *cuts], [*cuts, len(data)])]

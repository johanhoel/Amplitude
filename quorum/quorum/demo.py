"""python -m quorum demo: ten computers, ten USB tokens, one scenario.

The USB sticks are folders under a temporary directory. Unplugging a stick
renames its folder away, so the token file is gone the way it would be.
"""

import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import shamir
from .crypto import unseal
from .network import Network, form_group, rekey
from .node import LABEL_SHARE, Node, QuorumLost, SendError, message_aad, message_key
from .token import FileToken

IDS = list("ABCDEFGHIJ")
PIN = "demo-pin-2468"

COLORS = {"send": "36", "relay": "34", "open": "32;1", "drop": "90", "reject": "33",
          "freeze": "31;1", "roster": "35;1", "usb": "37", "fail": "31", "ok": "32"}


class Out:
    def __init__(self, color: bool):
        self.color = color

    def __call__(self, kind: str, text: str) -> None:
        tag = f"{kind:>6}"
        if self.color:
            tag = f"\033[{COLORS.get(kind, '0')}m{tag}\033[0m"
        print(f"  {tag}  {text}")

    def section(self, n: int, title: str) -> None:
        line = f"[{n}] {title}"
        print()
        print(f"\033[1m{line}\033[0m" if self.color else line)


def run(color: bool | None = None) -> int:
    if color is None:
        color = sys.stdout.isatty() and not os.environ.get("NO_COLOR")
    out = Out(color)
    root = Path(tempfile.mkdtemp(prefix="quorum-demo-"))
    usb, drawer = root / "usb", root / "drawer"
    drawer.mkdir(parents=True)
    try:
        return _scenario(out, usb, drawer)
    finally:
        shutil.rmtree(root, ignore_errors=True)


def _scenario(out: Out, usb: Path, drawer: Path) -> int:
    net = Network(log=out)
    captured = []
    real_deliver = net.deliver

    def tap(src, dst, p):
        captured.append((src, dst, p))
        real_deliver(src, dst, p)
    net.deliver = tap

    def unplug(*ids):
        for i in ids:
            os.rename(usb / i, drawer / i)
        out("usb", f"unplugged {' '.join(ids)}  ->  {len(net.online_ids())}/10 tokens connected")
        net.heartbeat()

    def plug(*ids):
        for i in ids:
            os.rename(drawer / i, usb / i)
            net.nodes[i].token.unlock(PIN)
        out("usb", f"plugged in {' '.join(ids)}  ->  {len(net.online_ids())}/10 tokens connected")
        net.heartbeat()

    def send(a, b, text):
        try:
            net.nodes[a].send(b, text)
            net.run()
        except (QuorumLost, SendError) as e:
            out("fail", f"{a} -> {b} refused: {e}")

    out.section(1, "Ten computers, ten USB tokens, threshold 5")
    for i in IDS:
        tok = FileToken.init(usb / i, PIN, serial=f"QK-{i}")
        tok.unlock(PIN)
        Node(i, tok, net)
    out("usb", "10 tokens initialised, PIN-protected, all connected")
    form_group(net, IDS, "demo-group", 5)

    out.section(2, "A sends to B")
    send("A", "B", "Board meeting moved to 14:00, room 3")

    out.section(3, "Three tokens unplugged: still 7 of 10, still works")
    unplug("H", "I", "J")
    send("A", "B", "Agenda attached in the shared folder")

    out.section(4, "Three more unplugged: 4 of 10, the chain freezes")
    unplug("E", "F", "G")
    send("A", "B", "Can anyone read this?")

    out.section(5, "E F G come back: the frozen epoch still refuses")
    plug("E", "F", "G")
    send("A", "B", "Retrying on the old keys")

    out.section(6, "Rekey: every connected token gets a new key")
    old_share = next(p for _, _, p in captured if p["type"] == "share")
    rekey(net)
    send("A", "B", "Back on fresh keys")
    out("usb", "replaying a share packet from epoch 1 to C")
    net.deliver("?", "C", old_share)
    net.run()

    out.section(7, "H I J return and rejoin at the next rekey")
    plug("H", "I", "J")
    send("H", "B", "H here, am I back?")
    rekey(net)
    send("H", "B", "H here, am I back?")

    out.section(8, "Five relays pool their shares without B")
    captured.clear()
    send("C", "B", "Only B can read this")
    _collusion(out, net, captured)

    out.section(9, "Inboxes")
    for i in IDS:
        inbox = net.nodes[i].inbox
        if inbox:
            out("ok", f"{i} has {len(inbox)} messages, from {' '.join(f for f, _ in inbox)}")
    return 0


def _collusion(out: Out, net: Network, captured: list) -> None:
    shares_pk = [(dst, p) for _, dst, p in captured if p["type"] == "share"]
    chunks = [p for _, _, p in captured if p["type"] == "chunk"]
    hb = shares_pk[0][1]["header"]
    h = json.loads(hb)
    pool = []
    for relay, p in shares_pk[: h["threshold"]]:
        s = unseal(net.nodes[relay].token, p["blob"], hb, LABEL_SHARE)
        pool.append((s[0], s[1:]))
    share_secret = shamir.combine(pool)
    ct = b"".join(c["data"] for c in sorted(chunks, key=lambda c: c["index"]))
    relays = " ".join(r for r, _ in shares_pk[: h["threshold"]])
    out("reject", f"{relays} rebuilt the share secret and hold the full ciphertext")
    try:
        # without B's token they have no X25519 result for the second half of the key
        key = message_key(share_secret, b"\0" * 32, h["id"], bytes.fromhex(h["eph"]))
        AESGCM(key).decrypt(bytes.fromhex(h["nonce"]), ct, message_aad(h))
        out("fail", "decrypted without B. This should never print.")
    except Exception:
        out("ok", "decryption fails: the other half of the key is on B's token")

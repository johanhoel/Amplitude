"""Writes docs/screenshots/{setup,message,kill,duress,remote}.jpg from a real run of the Rust app.

Seven throwaway sticks (A to G) form a group in person, go online through a local mailbox server,
send one message, then C pulls the kill switch. Every screen is real program output.

Needs the release binary (cargo build --release in rs/), pexpect and Node with Playwright.
Run from the quorum folder: python3 tools/live_screenshots.py
"""

import html
import io
import json
import os
import re
import socket
import subprocess
import tempfile
import time
from pathlib import Path

import pexpect

HERE = Path(__file__).resolve().parents[1]
BIN = str(HERE / "rs" / "target" / "release" / "quorum")
SHOTS = HERE / "docs" / "screenshots"
PW = "demo-only-passphrase-42"
DURESS = "demo-only-duress-phrase-7"
NAMES = "ABCDEFG"
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Screen:
    """One member's terminal. Everything the program prints is kept for the screenshot."""

    def __init__(self, name: str, stick: Path, env: dict):
        self.name, self.stick, self.env, self.text = name, stick, env, ""
        self.p = None

    def run(self, args: str, feed: list[str]) -> None:
        self.text += f"$ quorum {args}\n"
        p = pexpect.spawn(BIN, args.split(), env=self.env, encoding="utf-8", timeout=60, dimensions=(60, 200))
        for line in feed:
            p.expect(r"[:?]\s*$")
            p.sendline(line)
        p.expect(pexpect.EOF)
        self.text += p.before

    def start(self, pw: str = PW) -> None:
        self.text += f"$ quorum start {self.stick.name}\n"
        self.p = pexpect.spawn(BIN, ["start", str(self.stick)], env=self.env, encoding="utf-8", timeout=60,
                               dimensions=(60, 200))
        self.p.expect("Start password: ")
        self.text += self.p.before + self.p.after + "\n"
        self.p.sendline(pw)
        self.prompt()

    def prompt(self) -> None:
        self.p.expect(f"{re.escape(self.name)}> ")
        self.text += self.p.before + self.p.after

    def cmd(self, line: str, answers: tuple[str, ...] = ()) -> None:
        self.p.sendline(line)
        for a in answers:
            self.p.expect(r": $")
            self.text += self.p.before + self.p.after + "\n"
            self.p.sendline(a)
        if line in ("lock", "wipe"):
            self.p.expect(pexpect.EOF)
            self.text += self.p.before
            self.p = None
        else:
            self.prompt()

    def clean(self, qr: bool = True) -> str:
        t = ANSI.sub("", self.text).replace("\r", "")
        lines = [l.rstrip() for l in t.split("\n")]
        if not qr:  # a QR block becomes one line
            out = []
            for l in lines:
                if l.strip() and set(l.strip()) <= set("█▀▄ "):
                    if not out or out[-1] != "  [QR code]":
                        out.append("  [QR code]")
                elif not (out and out[-1] == "  [QR code]" and not l.strip()):
                    out.append(l)
            lines = out
        return "\n".join(lines).strip("\n")

    def cut(self) -> None:
        self.text = f"{self.name}> " if self.p else ""


def render(panes: list[tuple[str, str]], dst: Path, cols: int) -> None:
    def paint(t: str) -> str:
        t = html.escape(t)
        for word, color in (("KILLED", "#ff6b6b"), ("FROZEN", "#ff6b6b"), ("Locked.", "#69db7c"),
                            ("Unlocked.", "#69db7c"), ("signed (", "#69db7c"), ("joined", "#69db7c"),
                            ("sent (", "#69db7c"), ("is wiped", "#ff6b6b")):
            t = t.replace(html.escape(word), f'<span style="color:{color}">{html.escape(word)}</span>')
        t = re.sub(r"(\[[a-z0-9-]+\] [A-G]: )(.*)", r'\1<span style="color:#ffd43b">\2</span>', t)
        return t

    cells = "".join(
        "<div style='background:#1e1f24;border-radius:6px;overflow:hidden'>"
        f"<div style='padding:7px 12px;background:#2b2d33;color:#adb5bd;font:13px system-ui'>{html.escape(title)}</div>"
        "<pre style='margin:0;padding:10px 12px 12px;color:#e9ecef;font:12.5px/1.4 \"DejaVu Sans Mono\",Menlo,"
        f"Consolas,monospace;white-space:pre-wrap;word-break:break-all'>{paint(body)}</pre></div>"
        for title, body in panes)
    page = Path(tempfile.mkdtemp()) / "shot.html"
    page.write_text("<!doctype html><meta charset=utf-8><body style='margin:0;background:#111216;padding:10px'>"
                    f"<div style='display:grid;grid-template-columns:repeat({cols},1fr);gap:10px;align-items:start'>"
                    f"{cells}</div>")
    js = """const { chromium } = require('playwright');
(async () => { const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 300 }, deviceScaleFactor: 1 });
  await p.goto('file://' + SRC); await p.screenshot({ path: DST, fullPage: true, type: 'jpeg', quality: 88 });
  await b.close(); })();""".replace("SRC", json.dumps(str(page))).replace("DST", json.dumps(str(dst)))
    subprocess.run(["node", "-e", js], check=True)
    print(dst)


def main() -> None:
    root = Path(tempfile.mkdtemp())
    port = free_port()
    env = dict(os.environ, QUORUM_ALLOW_DIRECT="1", TERM="dumb")
    drop = subprocess.Popen([BIN, "drop", "--listen", f"127.0.0.1:{port}"], stdout=subprocess.DEVNULL)
    time.sleep(0.5)
    try:
        sc = {n: Screen(n, root / f"STICK-{n}", env) for n in NAMES}
        for n, s in sc.items():
            s.run(f"init {s.stick} --name {n}", [PW, PW])
            s.text = s.text.replace(str(s.stick), s.stick.name)
        gid = subprocess.run([BIN, "group-id", "board"], capture_output=True, text=True, check=True).stdout.strip()
        os.chdir(root)

        # In person: everyone writes a card, one laptop proposes, everyone signs and joins.
        for n, s in sc.items():
            s.cut()
            s.start()
            s.cmd(f"card {gid} card-{n}.json")
        a = sc["A"]
        a.text += "\n(on the shared laptop)\n"
        a.run(f"propose roster.json --threshold 5 {' '.join(f'card-{n}.json' for n in NAMES)}", [])
        a.text += "\nA> "
        for n, s in reversed(sc.items()):  # A signs last, so its screen shows the full count
            s.cmd("sign roster.json", ("yes",))
        for n, s in sc.items():
            s.cmd("join roster.json")
            s.cmd(f"set drop 127.0.0.1:{port}")
        render([("A: setting up the group in person", a.clean())], SHOTS / "setup.jpg", 1)

        # Online: heartbeats, A sends to B, relays C to G pass shares on, B reads it.
        for s in sc.values():
            s.cut()
            s.cmd("connect")
        for s in sc.values():
            s.cmd("sync")
        a.cut()
        a.cmd(f"online {gid}")
        a.cmd(f"send {gid} B the north gate at nine, bring the blue folder")
        for n in "CDEFG":
            sc[n].cut()
            sc[n].cmd("sync")
        sc["C"].cmd(f"inbox {gid}")
        b = sc["B"]
        b.cut()
        b.cmd("sync")
        b.cmd(f"inbox {gid}")
        render([("A: sends to B", a.clean()), ("C: a relay (opens one share, sees no text)", sc["C"].clean()),
                ("B: reads it", b.clean())], SHOTS / "message.jpg", 3)

        # Rotating keys: the first sync made key 1 on every stick; the next heartbeats announce it.
        time.sleep(26)
        for s in sc.values():
            s.cmd("sync")
        a.cut()
        a.cmd(f"id {gid}")
        b.cut()
        b.cmd(f"id {gid}")
        render([("A: its keys, and the rotating keys heard from the others", a.clean()),
                ("B: the same group", b.clean())], SHOTS / "keys.jpg", 2)

        # Kill switch: C wipes the group; the others receive the order on their next sync.
        c = sc["C"]
        c.cut()
        c.cmd(f"kill {gid}", ("KILL",))
        c.cmd("groups")
        for n in "ABDEFG":
            sc[n].cut()
            sc[n].cmd("sync")
            sc[n].cmd("groups")
        render([("C: pulls the kill switch", c.clean()), ("A: next sync", a.clean()), ("B: next sync", b.clean())],
               SHOTS / "kill.jpg", 3)

        # Duress: D sets a duress password; opening with it empties the stick and looks normal.
        # Wipe works while online (the background sync is stopped first).
        e = sc["E"]
        e.cut()
        e.cmd("wipe", ("WIPE",))
        assert "Wiped." in e.clean(), e.clean()
        assert not (e.stick / "data.bin").exists()

        d = sc["D"]
        for s in sc.values():
            if s is e:
                continue
            if s is not d:
                s.cmd("lock")
        d.cut()
        d.cmd("duress", (DURESS, DURESS))
        d.cmd("lock")
        d.text += "\n(D is forced to unlock and types the duress password)\n"
        d.start(DURESS)
        d.cmd("groups")
        d.cmd("lock")
        d.text += "\n(later, the real start password)\n"
        d.run(f"start {d.stick.name}", [PW])
        render([("D: duress password", d.clean())], SHOTS / "duress.jpg", 1)
        remote_scene(port, env, root)
    finally:
        drop.terminate()


def remote_scene(port: int, env: dict, root: Path) -> None:
    """Four people and a relay box set up a group without meeting, then the box relays."""
    names = ["A", "B", "C", "D", "box1"]
    sc = {n: Screen(n, root / f"R-{n}", env) for n in names}
    for n, s in sc.items():
        s.run(f"init {s.stick} --name {n}" + (" --relay" if n == "box1" else ""), [PW, PW])
    for s in sc.values():
        s.cut()
        s.start()
    a, b, box = sc["A"], sc["B"], sc["box1"]
    a.cmd(f"set drop 127.0.0.1:{port}")
    a.cut()
    a.cmd("invite team 5 3")
    line = re.search(r"127\.0\.0\.1:\d+ \S+ \S+", a.clean()).group(0)
    for s in [b, sc["C"], sc["D"], box]:
        s.cut()
        s.cmd(f"accept {line}")
    a.cmd("setup", ("yes",))
    for s in [b, sc["C"], sc["D"], box]:
        s.cmd("setup", ("yes",))
    a.cmd("setup")
    for s in [b, sc["C"], sc["D"], box]:
        s.cmd("setup")
    gid = line.split()[1]
    host_text, member_text = a.clean(qr=False), b.clean(qr=False)

    # The box runs on its own: unlock once, then it relays.
    box.cmd("lock")
    run = pexpect.spawn(BIN, ["run", str(box.stick)], env=env, encoding="utf-8", timeout=90, dimensions=(60, 200))
    log = io.StringIO()
    run.expect("Start password: ")
    run.logfile_read = log
    run.sendline(PW)
    run.expect("Running as")
    for n in "ABCD":
        sc[n].cmd("connect")
    time.sleep(1)
    for n in "ABCD":
        sc[n].cmd("sync")
    a.cmd(f"send {gid} B the relay box carried this")
    for n in "CD":
        sc[n].cmd("sync")
    run.expect("passed a share on to B", timeout=60)
    time.sleep(0.5)
    b.cut()
    b.cmd("sync")
    for _ in range(5):
        if "carried this" in b.clean():
            break
        time.sleep(1)
        b.cmd("sync")
    box_text = "$ quorum run R-box1\nStart password:\n" + ANSI.sub("", log.getvalue()).replace("\r", "").strip("\n")
    run.terminate(force=True)
    for s in sc.values():
        if s.p:
            s.cmd("lock")
    render([("A: hosts the group remotely", host_text), ("B: accepts the invite", member_text),
            ("box1: a relay box, unattended", box_text + "\n\n(B, a little later)\n" + b.clean())],
           SHOTS / "remote.jpg", 3)


if __name__ == "__main__":
    main()

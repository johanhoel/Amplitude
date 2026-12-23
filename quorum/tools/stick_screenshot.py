"""Writes docs/screenshots/stick-start.jpg: a real session with the Rust app on a throwaway stick.

Needs the release binary (cargo build --release in rs/), the `script` command and Node with Playwright.
Run from the quorum folder: python3 tools/stick_screenshot.py
"""

import html
import json
import subprocess
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
BIN = HERE / "rs" / "target" / "release" / "quorum"
PW = "demo-only-passphrase-42"


def session(cmd: str, feed: list[tuple[float, str]]) -> str:
    p = subprocess.Popen(["script", "-qfc", cmd, "/dev/null"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    try:
        for wait, line in feed:
            time.sleep(wait)
            p.stdin.write((line + "\n").encode())
            p.stdin.flush()
    except BrokenPipeError:
        pass  # the app already quit
    try:
        p.wait(timeout=8)  # init and a wrong password end by themselves
    except subprocess.TimeoutExpired:
        pass
    try:
        p.stdin.close()
    except BrokenPipeError:
        pass
    return p.stdout.read().decode().replace("\r", "")


def main() -> None:
    stick = Path(tempfile.mkdtemp()) / "USB-STICK"
    out = [f"$ quorum init {stick.name} --name A"]
    out += session(f"{BIN} init {stick} --name A", [(0.5, PW), (0.3, PW)]).splitlines()
    out += ["", f"$ ls {stick.name}"] + [f"data.bin   ({(stick / 'data.bin').stat().st_size} bytes, random-looking)"]
    out += ["", f"$ quorum start {stick.name}"]
    out += session(f"{BIN} start {stick}", [(0.5, "not the password")]).splitlines()
    out += ["", f"$ quorum start {stick.name}"]
    out += session(f"{BIN} start {stick}", [(0.5, PW), (2.5, "help"), (0.3, "id"), (0.3, "lock")]).splitlines()
    body = "\n".join(html.escape(l) for l in out if l.strip() or l == "")
    for word, color in (("Locked.", "#69db7c"), ("Unlocked.", "#69db7c"), ("quorum: wrong", "#ff6b6b")):
        body = body.replace(html.escape(word), f'<span style="color:{color}">{html.escape(word)}</span>')
    page = stick.parent / "shot.html"
    page.write_text(
        "<!doctype html><meta charset=utf-8><body style='margin:0;background:#1e1f24'>"
        "<div style='padding:10px 14px;background:#2b2d33;color:#adb5bd;font:13px system-ui'>quorum on a USB stick</div>"
        "<pre style='margin:0;padding:14px 18px 18px;color:#e9ecef;"
        "font:14px/1.45 \"DejaVu Sans Mono\",Menlo,Consolas,monospace;white-space:pre-wrap'>" + body + "</pre>")
    dst = HERE / "docs" / "screenshots" / "stick-start.jpg"
    js = """const { chromium } = require('playwright');
(async () => { const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 1 });
  await p.goto('file://' + SRC); await p.screenshot({ path: DST, fullPage: true, type: 'jpeg', quality: 88 });
  await b.close(); })();""".replace("SRC", json.dumps(str(page))).replace("DST", json.dumps(str(dst)))
    subprocess.run(["node", "-e", js], check=True)
    print(dst)


if __name__ == "__main__":
    main()

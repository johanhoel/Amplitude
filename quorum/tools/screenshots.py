"""Writes docs/screenshots/*.jpg from the demo's terminal output.

Needs Node with Playwright and Chromium (npm i -g playwright && npx playwright install chromium).
Run from the quorum folder: python3 tools/screenshots.py
"""

import html
import io
import json
import re
import subprocess
import sys
import tempfile
from contextlib import redirect_stdout
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
from quorum.demo import run  # noqa: E402

SHOTS = {  # file -> demo sections it shows
    "send": [1, 2],
    "quorum-loss": [3, 4, 5],
    "rekey": [6, 7],
    "collusion": [8, 9],
}
ANSI = {"0": "", "1": "font-weight:700", "31": "color:#ff6b6b", "32": "color:#69db7c", "33": "color:#ffd43b",
        "34": "color:#74c0fc", "35": "color:#e599f7", "36": "color:#66d9e8", "37": "color:#dee2e6",
        "90": "color:#868e96"}


def to_html(line: str) -> str:
    out, open_span = [], False
    for part in re.split(r"(\033\[[0-9;]*m)", line):
        m = re.fullmatch(r"\033\[([0-9;]*)m", part)
        if not m:
            out.append(html.escape(part))
            continue
        if open_span:
            out.append("</span>")
            open_span = False
        style = ";".join(ANSI.get(c, "") for c in m.group(1).split(";") if ANSI.get(c))
        if style:
            out.append(f'<span style="{style}">')
            open_span = True
    if open_span:
        out.append("</span>")
    return "".join(out)


def main() -> None:
    buf = io.StringIO()
    with redirect_stdout(buf):
        run(color=True)
    sections, current = {}, None
    for line in buf.getvalue().splitlines():
        m = re.match(r"(?:\033\[1m)?\[(\d+)\]", line)
        if m:
            current = int(m.group(1))
        if current:
            sections.setdefault(current, []).append(line)
    jobs = []
    tmp = Path(tempfile.mkdtemp())
    for name, nums in SHOTS.items():
        lines = [to_html(l) for n in nums for l in sections[n]]
        page = tmp / f"{name}.html"
        page.write_text(
            "<!doctype html><meta charset=utf-8><body style='margin:0;background:#1e1f24'>"
            "<div style='padding:10px 14px;background:#2b2d33;color:#adb5bd;font:13px system-ui'>"
            "$ python -m quorum demo</div>"
            "<pre id=t style='margin:0;padding:14px 18px 18px;color:#e9ecef;"
            "font:13.5px/1.45 \"DejaVu Sans Mono\",Menlo,Consolas,monospace;white-space:pre-wrap'>"
            + "\n".join(lines).rstrip() + "</pre>")
        jobs.append([str(page), str(HERE / "docs" / "screenshots" / f"{name}.jpg")])
    js = """
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 1 });
  for (const [src, dst] of JOBS) {
    await p.goto('file://' + src);
    await p.screenshot({ path: dst, fullPage: true, type: 'jpeg', quality: 88 });
    console.log(dst);
  }
  await b.close();
})();
""".replace("JOBS", json.dumps(jobs))
    subprocess.run(["node", "-e", js], check=True)


if __name__ == "__main__":
    main()

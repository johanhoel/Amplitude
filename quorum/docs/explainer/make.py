"""Builds the Quorum picture book (PDF) and the narrated video (MP4) from scenes.py.

Needs: Node with Playwright and Chromium, ffmpeg, and espeak-ng with the mbrola-us1 voice
(Debian/Ubuntu: apt install espeak-ng mbrola mbrola-us1).

    python3 make.py            # both
    python3 make.py pdf        # only the book
    python3 make.py video      # only the video
"""

import base64
import json
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

from scenes import SCENES

HERE = Path(__file__).resolve().parent
OUT_PDF = HERE / "quorum-for-kids.pdf"
OUT_MP4 = HERE / "quorum-for-kids.mp4"
FPS = 24
LEAD = 0.8    # seconds of picture before the voice starts
TAIL = 1.4    # seconds after the voice ends

CSS = """
@font-face { font-family: Fredoka; font-weight: 400; src: url(data:font/ttf;base64,F400); }
@font-face { font-family: Fredoka; font-weight: 700; src: url(data:font/ttf;base64,F700); }
@page { size: 1920px 1080px; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; font-family: Fredoka, sans-serif; color: #2d3047; }
.page { width: 1920px; height: 1080px; position: relative; overflow: hidden; break-after: page; }
.page svg { position: absolute; left: 0; top: 0; }
.page svg text { font-family: Fredoka, sans-serif; }
.text { position: absolute; left: 110px; right: 110px; top: 815px; height: 225px; padding: 0 60px;
        display: flex; align-items: center; justify-content: center; text-align: center;
        font-size: 50px; line-height: 1.25; background: #fff; border: 6px solid #2d3047;
        border-radius: 44px; box-shadow: 0 10px 0 rgba(45,48,71,.18); }
.num { position: absolute; right: 50px; top: 30px; font-size: 34px; font-weight: 700; opacity: .45; }
.a { transform-box: fill-box; transform-origin: center; animation-duration: .7s;
     animation-fill-mode: backwards; animation-timing-function: cubic-bezier(.34,1.56,.64,1); }
.pop { animation-name: pop; }
.fly { animation-name: fly; animation-duration: 1.2s; animation-timing-function: cubic-bezier(.45,0,.25,1.15); }
.drop { animation-name: drop; animation-duration: .9s; animation-timing-function: cubic-bezier(.3,1.4,.6,1); }
.fade { animation-name: fade; animation-duration: .8s; animation-timing-function: ease; }
.dim { animation-name: dim; animation-duration: 1.2s; animation-timing-function: ease; }
.shiver { animation: shiver .22s linear infinite; }
.pulse { animation: pulse 1.6s ease-in-out infinite alternate; }
.float { animation: float 1.8s ease-in-out infinite alternate; }
@keyframes pop { from { transform: scale(0); opacity: 0; } }
@keyframes fly { from { transform: translate(var(--fx), var(--fy)) scale(.4); opacity: 0; } }
@keyframes drop { from { transform: translateY(-500px); opacity: 0; } }
@keyframes fade { from { opacity: 0; } }
@keyframes dim { from { opacity: 1; } }
@keyframes shiver { 0%,100% { transform: translateX(0); } 25% { transform: translateX(-5px); } 75% { transform: translateX(5px); } }
@keyframes pulse { to { transform: scale(1.1); } }
@keyframes float { to { transform: translateY(-14px); } }
body.static .a { animation: none !important; }
body.video .page { display: none; }
body.video .page.on { display: block; }
"""


def build_html() -> tuple[str, list[str]]:
    css = CSS
    for w in ("400", "700"):
        css = css.replace(f"F{w}", base64.b64encode((HERE / "fonts" / f"fredoka-{w}.ttf").read_bytes()).decode())
    pages, words = [], []
    for i, scene in enumerate(SCENES, 1):
        bg, art, say = scene()
        words.append(say)
        pages.append(f'<section class="page" style="background:{bg}">'
                     f'<svg viewBox="0 0 1920 800" width="1920" height="800">{"".join(art)}</svg>'
                     f'<div class="text">{say}</div><div class="num">{i} / {len(SCENES)}</div></section>')
    return (f'<!doctype html><html><head><meta charset="utf-8"><title>The Secret Club of Ten Computers</title>'
            f'<style>{css}</style></head><body>{"".join(pages)}</body></html>'), words


NODE = r"""
const { chromium } = require('playwright');
const job = JSON.parse(process.argv[1]);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await p.goto('file://' + job.html);
  await p.evaluate(() => document.fonts.ready);
  if (job.pdf) {
    await p.evaluate(() => document.body.classList.add('static'));
    await p.pdf({ path: job.pdf, width: '1920px', height: '1080px', printBackground: true });
  }
  if (job.frames) {
    await p.evaluate(() => document.body.classList.add('video'));
    let frame = 0;
    const lengths = [];
    for (let s = 0; s < job.voice.length; s++) {
      const end = await p.evaluate((s) => {
        document.querySelectorAll('.page').forEach((el, i) => el.classList.toggle('on', i === s));
        document.body.offsetHeight;
        let end = 0;
        for (const a of document.getAnimations()) {
          a.pause();
          const t = a.effect.getComputedTiming();
          if (isFinite(t.endTime)) end = Math.max(end, t.endTime / 1000);
        }
        return end;
      }, s);
      const secs = Math.max(job.lead + job.voice[s] + job.tail, end + 1.5);
      lengths.push(secs);
      const n = Math.round(secs * job.fps);
      for (let f = 0; f < n; f++) {
        await p.evaluate((ms) => { for (const a of document.getAnimations()) a.currentTime = ms; }, f * 1000 / job.fps);
        await p.screenshot({ path: `${job.frames}/${String(frame++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 });
      }
      console.log(`scene ${s + 1}: ${secs.toFixed(1)} s`);
    }
    require('fs').writeFileSync(job.frames + '/lengths.json', JSON.stringify(lengths));
  }
  await b.close();
})();
"""


def node(job: dict) -> None:
    subprocess.run(["node", "-e", NODE, json.dumps(job)], check=True)


def speak(text: str, path: Path) -> float:
    subprocess.run(["espeak-ng", "-v", "mb-us1", "-s", "135", "-g", "4", "-w", str(path), text], check=True,
                   stderr=subprocess.DEVNULL)
    with wave.open(str(path)) as w:
        return w.getnframes() / w.getframerate()


def soundtrack(clips: list[Path], lengths: list[float], out: Path) -> None:
    with wave.open(str(clips[0])) as w:
        params = w.getparams()
    rate, width, ch = params.framerate, params.sampwidth, params.nchannels
    silence = lambda secs: b"\0" * (int(secs * rate) * width * ch)
    with wave.open(str(out), "wb") as o:
        o.setparams(params)
        for clip, secs in zip(clips, lengths):
            with wave.open(str(clip)) as w:
                speech = w.readframes(w.getnframes())
            body = silence(LEAD) + speech
            total = int(round(secs * FPS)) / FPS
            o.writeframes(body + silence(max(0.0, total - len(body) / (rate * width * ch))))


def main() -> None:
    want = sys.argv[1:] or ["pdf", "video"]
    html, words = build_html()
    work = Path(tempfile.mkdtemp(prefix="quorum-kids-"))
    try:
        page = work / "book.html"
        page.write_text(html)
        if "pdf" in want:
            node({"html": str(page), "pdf": str(OUT_PDF)})
            print(f"wrote {OUT_PDF}")
        if "video" in want:
            clips = [work / f"say{i:02d}.wav" for i in range(len(words))]
            voice = [speak(t, c) for t, c in zip(words, clips)]
            frames = work / "frames"
            frames.mkdir()
            node({"html": str(page), "frames": str(frames), "voice": voice, "fps": FPS, "lead": LEAD, "tail": TAIL})
            lengths = json.loads((frames / "lengths.json").read_text())
            soundtrack(clips, lengths, work / "voice.wav")
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(frames / "%05d.jpg"),
                            "-i", str(work / "voice.wav"), "-c:v", "libx264", "-preset", "slow", "-crf", "22",
                            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
                            "-movflags", "+faststart", "-shortest", str(OUT_MP4)], check=True)
            print(f"wrote {OUT_MP4} ({sum(lengths):.0f} s)")
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()

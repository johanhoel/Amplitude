# Quorum: latest changes

Newest changes first.

## 2026-12-23

- The Rust app starts (`rs/`, version 0.2). It runs from a member's USB stick and keeps everything in
  one encrypted file, `data.bin`, behind a start password (Argon2id at 256 MiB, then
  XChaCha20-Poly1305). The file has no header and is padded to 256 KiB steps.
  `quorum init <stick> --name A` sets a stick up; `quorum start <stick>` unlocks it.
- The protocol from the Python model, ported: Shamir 5-of-N, relays, freeze, rekey, roster checks.
  Every seal now combines X25519 with ML-KEM-768, so recorded traffic stays closed against
  quantum computers. Envelope labels moved to v2; Python and Rust messages do not mix.
- 22 Rust tests. CI runs them on Linux, Windows and macOS, with clippy, and keeps the three builds.
- New screenshot: `stick-start.jpg`, from `tools/stick_screenshot.py`.

## 2026-12-22 (2)

- A picture book (13 pages, PDF) and a 3-minute narrated video (MP4) that explain Quorum to a five-year-old:
  ten computer friends, magic keys, a box with a two-part lock, puzzle pieces in envelopes. Both come from
  `docs/explainer/scenes.py` through `docs/explainer/make.py`. The voice is espeak-ng with mbrola-us1.
- New screenshot: `explainer.jpg`.

## 2026-12-22

- First version (0.1). Ten computers in one process, USB tokens as folders, threshold 5.
  Send A to B through Shamir-split keys and randomly cut ciphertext; freeze below 5 connected tokens;
  rekey with new keys on every token; rejoin after being left out.
- 22 tests in `tests/test_quorum.py`, run by `.github/workflows/quorum-tests.yml`.
- Screenshots: `send.jpg`, `quorum-loss.jpg`, `rekey.jpg`, `collusion.jpg`, from `tools/screenshots.py`.

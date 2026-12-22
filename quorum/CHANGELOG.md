# Quorum: latest changes

Newest changes first.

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

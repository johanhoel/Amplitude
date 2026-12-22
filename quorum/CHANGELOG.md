# Quorum: latest changes

Newest changes first.

## 2026-12-22

- First version (0.1). Ten computers in one process, USB tokens as folders, threshold 5.
  Send A to B through Shamir-split keys and randomly cut ciphertext; freeze below 5 connected tokens;
  rekey with new keys on every token; rejoin after being left out.
- 22 tests in `tests/test_quorum.py`, run by `.github/workflows/quorum-tests.yml`.
- Screenshots: `send.jpg`, `quorum-loss.jpg`, `rekey.jpg`, `collusion.jpg`, from `tools/screenshots.py`.

# Quorum: latest changes

Newest changes first.

## 2026-12-24

- Rust app 0.5. Forward secrecy: every stick makes a new encryption key pair each day and announces
  it in its signed heartbeats; the others encrypt to the newest key heard. Retired keys and the roster
  key are destroyed after 72 hours, so a seized stick and its password open only the last three days
  of recorded traffic. Each seal carries a 4-byte tag, different every time, that tells the recipient
  which key to use without telling the server when keys change.
- Stronger margins: ML-KEM-1024 instead of ML-KEM-768, every symmetric encryption runs
  AES-256-GCM-SIV inside XChaCha20-Poly1305 with separate keys, and the start password costs
  Argon2id 1 GiB (was 256 MiB). Mailbox ids now come from the identity key.
- The file and wire formats changed: sticks from 0.4 must be set up again, and a group must all run 0.5.
- Linux programs are now static (musl), so they run on Tails, Debian 12 and Raspberry Pi OS.
  New `pilot/tails.md`: running Quorum from Tails, with or without a YubiKey.
- `id <group>` shows the rotating key, when old keys and the roster key are destroyed, and the key
  number heard from each member.
- 58 Rust tests. New screenshot: `keys.jpg`; the other live screenshots were taken again with 0.5.

## 2026-12-23 (3)

- Rust app 0.4. Remote group setup: `invite <name> <members> <threshold>` prints one line (mailbox
  server, group id, a 160-bit code in 8 groups of 4 characters). Members `accept` it; `setup` moves
  each step on and shows the roster to compare by voice. Setup traffic is encrypted under the code and
  padded like everything else. `reinvite` gives an existing (or frozen) group new keys the same way.
- Relay boxes: `init --relay` and `quorum run`. A box relays and counts as online but cannot send,
  receive or kill, and does not count towards a new epoch. Rosters must have fewer boxes than the
  threshold. `docs/relay-boxes.md` covers the trade-offs, costs and where to put them.
- Pilot kit in `pilot/`: `server-setup.sh` (mailbox server as a systemd service behind a Tor onion
  address), `relay-box-setup.sh` (relay box with SSH over Tor for unlocking), a member quickstart and
  a test plan. CI now also builds for Raspberry Pi (Linux arm64) and one macOS program for Intel and
  Apple silicon, and packs everything into one `quorum-pilot-kit` download.
- 56 Rust tests.
- New screenshot: `remote.jpg`.

## 2026-12-23 (2)

- Rust app 0.3. Kill switch per group: `kill <group>` signs an order, wipes the group on this stick,
  and sends the order to every member, whose sticks wipe it on their next sync. Only members of the
  newest epoch can kill. An order that cannot be sent stays on the stick until it can.
- Duress password (`duress`): unlocking with it empties the stick and looks like a normal unlock.
  `wipe` destroys the whole stick.
- In-person group setup: `card`, `quorum propose` (fingerprint and QR code), `sign`, `join`. A stick
  signs one roster per epoch, and each roster carries the hash of the one before it.
- Network: a mailbox server (`quorum drop`) reached only through Tor as a .onion address, 16 KiB
  sealed and padded frames, signed heartbeats, automatic freeze, a background sync every 15 to 25 s.
- YubiKey second factor (`--yubikey`, through `ykman`). Kills, wipes and duress unlocks put a new
  secret in the key, so old copies of `data.bin` in flash memory can no longer be opened. The new file
  is written before the key is reprogrammed, so pulling the stick or key midway loses nothing.
- Fixes from a security review: a relay could block a message with a duplicate share x; a crafted
  header could crash a node; a replayed message showed twice; a second header under the same id could
  spoil a message; `wipe` failed while online; heartbeats could be dated into the future; a duress
  password could be found in a copied file without the YubiKey; a duress unlock took two touches.
- 50 Rust tests. `tools/live_screenshots.py` runs seven real sticks against a local mailbox server.
- `docs/how-it-works.md`: one message from setup to reading, every tampering case, the kill switch.
- New screenshots: `setup.jpg`, `message.jpg`, `kill.jpg`, `duress.jpg`. `stick-start.jpg` redone.
- The file format changed; 0.2 sticks must be set up again.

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

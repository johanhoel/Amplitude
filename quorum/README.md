# Quorum

Encrypted messaging for a group of up to 10 computers, where reading a message takes 5 hardware tokens.

Every computer has a USB token holding its keys. When A writes to B, the message key is split over
the other computers with Shamir secret sharing, 5 of them needed to rebuild it, and the ciphertext is
cut into random pieces that travel through those same computers. B rebuilds the key from 5 shares plus
its own token. If fewer than 5 tokens are connected, the group freezes its keys, and nobody sends
again until every connected token has been given a new key.

There are two versions side by side. `quorum/` (Python, 0.1) is the working model: ten computers in
one process, folders standing in for USB sticks. `rs/` (Rust, 0.2) is the start of the real app for
Windows, macOS and later phones. It runs from each member's USB stick and stores everything there
encrypted behind a start password, and its encryption also holds against future quantum computers.
Networking, group setup over the wire and hardware-key support are the next steps; see Notes.

## Screenshots

| | |
|---|---|
| ![Send](docs/screenshots/send.jpg)<br>**Send**: A writes to B. Eight relays each open one share with their token and pass it on; B rebuilds the key | ![Quorum loss](docs/screenshots/quorum-loss.jpg)<br>**Quorum loss**: at 4 of 10 tokens every computer freezes the epoch, and it stays frozen when the tokens come back |
| ![Rekey](docs/screenshots/rekey.jpg)<br>**Rekey**: every connected token gets a new key, a replayed old packet is dropped, and devices that were away rejoin at the next rekey | ![Collusion](docs/screenshots/collusion.jpg)<br>**Collusion**: five relays pool their shares and the full ciphertext, and still cannot decrypt without B's token |
| ![Explainer](docs/screenshots/explainer.jpg)<br>**Explainer**: the picture book, page 8 of 13. A 3-minute narrated video tells the same story | ![Stick](docs/screenshots/stick-start.jpg)<br>**Stick**: the Rust app sets up a stick, refuses a wrong start password, unlocks with the right one and locks again |

## Features

- Every computer's keys live on a PIN-protected USB token. Pull the stick and its keys are dropped from memory.
- Message key = HKDF(Shamir secret, X25519 with B's token). Reading needs 5 relay tokens and B's token.
- The relays are where the message is partly decrypted: each one opens its own share and re-seals it to B.
  No relay, and no group of relays, sees the message.
- The ciphertext is cut into 2 to 8 pieces of random length, each sent through several randomly picked relays.
- Up to `relays - 5` relays can drop out mid-message, or hand over a false share or chunk, and B still reads it.
- Fewer than 5 of 10 tokens connected freezes the group. A frozen epoch never thaws; only a rekey ends it.
- A rekey gives every connected token a new encryption key and overwrites the old one. Computers that
  were away learn they were left out and rejoin at the following rekey.
- A new roster is valid only if 5 members of the previous one sign it.
- Packets from an old epoch, replays and tampered chunks are dropped.
- Rust app: everything it stores (member name, private keys, roster, messages) is in one file on the
  stick, `data.bin`, encrypted with XChaCha20-Poly1305 under a key from the start password
  (Argon2id, 256 MiB). The file has no header and is padded to 256 KiB steps, so it reads as random bytes.
- Rust app: every seal combines X25519 and ML-KEM-768 (quantum-safe). Breaking a message
  needs both broken.

## Install

The Python model needs Python 3.10 or newer:

```bash
cd quorum
pip install -r requirements.txt
```

The Rust app needs Rust 1.80 or newer. Build it, then copy the program onto each member's stick:

```bash
cd quorum/rs
cargo build --release      # target/release/quorum, or quorum.exe on Windows
```

CI builds it for Linux, Windows and macOS on every push (the `quorum-tests` workflow keeps the
three programs as downloads).

## Use

### The stick (Rust app)

Set up a member's stick once, then start from it each time. On Windows the stick is a drive letter:

```bash
quorum init E:\ --name A        # choose the start password; writes E:\data.bin
quorum start E:\                # asks the start password, then a prompt: help, id, inbox, passwd, lock
```

`lock` saves, wipes the keys from memory and quits. A wrong password is refused after a 2-second wait.

### The model (Python)

Run the ten-computer scenario shown in the screenshots:

```bash
python -m quorum demo
```

Write a token to a USB stick and read its public keys back:

```bash
python -m quorum token init /media/usb        # Windows: python -m quorum token init E:\
python -m quorum token show /media/usb
```

For people who are not engineers (or are five), there is a picture book and a narrated video:
[docs/explainer/quorum-for-kids.pdf](docs/explainer/quorum-for-kids.pdf) and
[docs/explainer/quorum-for-kids.mp4](docs/explainer/quorum-for-kids.mp4). Both are built from
`docs/explainer/scenes.py` by `python3 docs/explainer/make.py`, which needs Playwright, ffmpeg and
espeak-ng with the mbrola-us1 voice.

Tests:

```bash
python -m unittest discover -s tests -v
```

## How it is built

```
quorum/
  quorum/shamir.py    Shamir secret sharing over GF(256)
  quorum/crypto.py    X25519 sealing, HKDF-SHA256, AES-256-GCM, Ed25519 checks
  quorum/token.py     the USB token: keys sealed with scrypt(PIN) + AES-GCM, removal detection
  quorum/roster.py    members, epoch, threshold, signatures; checks each epoch against the last
  quorum/node.py      one computer: send, relay, collect, open
  quorum/network.py   in-process message bus, form_group() and rekey()
  quorum/demo.py      the scenario
  tests/              22 tests
  rs/src/shamir.rs    Rust: Shamir over GF(256)
  rs/src/crypto.rs    Rust: XChaCha20-Poly1305, HKDF, hybrid X25519 + ML-KEM-768 seal
  rs/src/token.rs     Rust: the key holder (software now, hardware later)
  rs/src/roster.rs    Rust: members, epochs, signatures
  rs/src/group.rs     Rust: freeze below threshold, form_group, rekey
  rs/src/message.rs   Rust: send, relay, collect, open
  rs/src/vault.rs     Rust: the encrypted data.bin on the stick
  rs/src/main.rs      Rust: the quorum program (init, start)
  rs/tests/           Rust: 22 tests, the Python scenarios plus the vault
  tools/screenshots.py  regenerates docs/screenshots from the demo
  docs/explainer/     the picture book and video: scenes.py (drawings and words), make.py (PDF + MP4)
```

### Sending A to B, step by step

1. A draws a 32-byte secret S and does an X25519 exchange with B's token key, giving P.
   The message key is HKDF(S | P).
2. A encrypts with AES-256-GCM and cuts the ciphertext into pieces. Each piece goes through
   `relays - 5 + 1` relays. The signed header carries a SHA-256 of every piece.
3. A splits S into one Shamir share per online relay (all members except A and B), any 5 of which
   rebuild S, and seals each share to that relay's token.
4. Each relay checks A's signature and the epoch, opens its share with its token, re-seals it to B
   and signs what it forwards.
5. B takes the first 5 shares that produce a key that decrypts, and computes P with its own token.

### The two thresholds

The group rule counts all tokens: fewer than 5 of the 10 connected freezes the epoch.
The message rule counts relays: a message needs 5 relays online besides the sender and the recipient,
so sending takes 7 connected tokens. With 5 or 6 connected the group stays unfrozen but sends are refused.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `epoch N is frozen: rekey before sending` | Fewer than 5 tokens were connected at some point. Connect at least 5 members of epoch N and run a rekey. |
| `rekey needs 5 tokens from epoch N` | Fewer than 5 members of the current epoch are connected. Plug more in. |
| `X is not in epoch N: it rejoins at the next rekey` | X was unplugged during the last rekey. Run another rekey with X connected. |
| `3 relays online, a message needs 5` | 7 tokens must be connected to send. |
| `wrong start password, or the stick's data is damaged` | Retype it. There is no reset: a forgotten start password means the stick's keys and messages are gone, and the member rejoins at the next rekey with a new stick. |
| `the start password needs at least 12 characters` | Use a longer one. Four or five unrelated words work well. |
| `wrong PIN` / `token is locked` | Unlock the token again; pulling the stick drops its keys from memory. |

## Notes

- Not audited. Do not trust it with real secrets yet; until then use Signal on locked-down phones.
- The program on the stick is not encrypted, only everything it stores. A computer has to read a
  program to start it, and Windows and macOS do not start one straight from memory. A seized stick
  shows that it carries this program and nothing about the member, the group or the messages.
  The program can be renamed to anything.
- The start password can be attacked offline once someone copies `data.bin`; Argon2id makes each
  guess cost about a second and 256 MiB. `Vault` already takes a second factor that is mixed into
  the key (`second` in `vault.rs`); wiring a YubiKey's HMAC challenge into it stops that attack.
- Not yet done: keeping keys out of the swap file (mlock / VirtualLock), and a duress password.
- Relays see who writes to whom and when (sender and recipient are in the signed header). They do not see content.
- The FileToken keeps keys in a file on the stick, sealed with the PIN. Someone with the stick and the
  PIN has the keys. A smart-card token (YubiKey 5.7+ or Nitrokey 3, which do X25519 and Ed25519 on the
  chip) keeps them from ever leaving the hardware. `token.py` is the interface to replace:
  `present`, `sign`, `dh`, `rotate`.
- Python cannot reliably wipe memory, so a rotated key can linger in RAM until the process exits.
- Roadmap, in order: group setup in person (keys exchanged and checked by QR code), transport over
  Tor onion services with fixed-size packets and cover traffic, relay boxes (an always-on machine
  per member with its key plugged in), YubiKey / Nitrokey support for the second factor and
  the Ed25519 and X25519 keys, MLS (RFC 9420) for group chats, a desktop app with a proper
  interface, then iOS and Android from the same Rust core, then an external audit.
- Licence: none chosen yet.

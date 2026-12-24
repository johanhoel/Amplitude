# Quorum

Encrypted messaging for a group of up to 10 computers, where reading a message takes 5 hardware tokens.

Every computer has a USB token holding its keys. When A writes to B, the message key is split over
the other computers with Shamir secret sharing, 5 of them needed to rebuild it, and the ciphertext is
cut into random pieces that travel through those same computers. B rebuilds the key from 5 shares plus
its own token. If fewer than 5 tokens are connected, the group freezes its keys, and nobody sends
again until every connected token has been given a new key.

There are two versions side by side. `quorum/` (Python, 0.1) is the working model: ten computers in
one process, folders standing in for USB sticks. `rs/` (Rust, 0.5) is the real app for Windows,
macOS and Linux (Tails included). It runs from each member's USB stick, stores everything there encrypted behind a start password
and an optional YubiKey, talks to the other members only through a mailbox server on Tor, and has a
kill switch per group and a duress password. Groups can be set up in person or remotely, and relay
boxes (always-on machines) keep a group able to send when most laptops are closed. Its encryption also holds against future quantum
computers, and encryption keys rotate daily, so a stick seized later cannot open older recordings. Phones, a desktop interface and an external audit are still to come; see Notes.

[docs/how-it-works.md](docs/how-it-works.md) follows one message from setup to reading, with every
tampering case and the kill switch. [docs/relay-boxes.md](docs/relay-boxes.md) covers relay boxes,
[pilot/](pilot/README.md) is a kit for a two-week trial, and [pilot/tails.md](pilot/tails.md) runs
the app from Tails.

## Screenshots

| | |
|---|---|
| ![Send](docs/screenshots/send.jpg)<br>**Send**: A writes to B. Eight relays each open one share with their token and pass it on; B rebuilds the key | ![Quorum loss](docs/screenshots/quorum-loss.jpg)<br>**Quorum loss**: at 4 of 10 tokens every computer freezes the epoch, and it stays frozen when the tokens come back |
| ![Rekey](docs/screenshots/rekey.jpg)<br>**Rekey**: every connected token gets a new key, a replayed old packet is dropped, and devices that were away rejoin at the next rekey | ![Collusion](docs/screenshots/collusion.jpg)<br>**Collusion**: five relays pool their shares and the full ciphertext, and still cannot decrypt without B's token |
| ![Explainer](docs/screenshots/explainer.jpg)<br>**Explainer**: the picture book, page 8 of 13. A 3-minute narrated video tells the same story | ![Stick](docs/screenshots/stick-start.jpg)<br>**Stick**: the Rust app sets up a stick, refuses a wrong start password, unlocks with the right one and locks again |
| ![Setup](docs/screenshots/setup.jpg)<br>**Setup**: seven members meet, write cards, check one roster fingerprint (also as a QR code), sign and join | ![Message](docs/screenshots/message.jpg)<br>**Message**: A sends to B over the mailbox server; relay C passes its share on without seeing the text; B reads it |
| ![Kill](docs/screenshots/kill.jpg)<br>**Kill switch**: C kills the group; A and B wipe it on their next sync and keep only a tombstone | ![Duress](docs/screenshots/duress.jpg)<br>**Duress**: D unlocks with the duress password and gets an empty stick; the real password no longer opens anything |
| ![Remote](docs/screenshots/remote.jpg)<br>**Remote setup and a relay box**: A invites, B accepts, both check the same fingerprint; the unattended box passes a share on to B | ![Keys](docs/screenshots/keys.jpg)<br>**Rotating keys**: `id` shows each stick's current rotating key, when the roster key will be destroyed, and the key number heard from every other member |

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
  stick, `data.bin`, encrypted under a key from the start password (Argon2id, 1 GiB, 3 passes).
  The file has no header and is padded to 256 KiB steps, so it reads as random bytes.
- Rust app: every seal combines X25519 and ML-KEM-1024 (quantum-safe). Breaking a message
  needs both broken.
- Rust app: every symmetric encryption runs two unrelated ciphers, AES-256-GCM-SIV inside
  XChaCha20-Poly1305, with separate keys. Reading anything needs both broken.
- Rust app: forward secrecy. Each stick makes a new encryption key every 24 hours and announces it in
  its signed heartbeats; the others encrypt to it. Old keys, and the roster key, are destroyed after
  72 hours, so a stick seized with its password opens only the last three days of recorded traffic.
- Rust app: with `--yubikey`, the key that opens `data.bin` also needs the YubiKey's HMAC answer,
  so a copied file cannot be attacked offline.
- Rust app: a kill switch per group. One member signs a kill order; every stick that gets it wipes
  that group, keeps a tombstone, and replaces its file key (and the YubiKey secret), so old copies
  left in flash memory cannot be opened. Only members of the newest epoch can kill.
- Rust app: a duress password. Unlocking with it empties the stick and looks like a normal unlock.
- Rust app: members talk only to a mailbox server reached as a Tor .onion address. Every frame is
  16 KiB, sealed to its recipient and padded with random bytes.
- Rust app: remote setup. The host's `invite` prints one line; members `accept` it and the cards,
  roster and signatures travel through the mailbox server, encrypted under the invite code. Everyone
  still compares the roster fingerprint by voice before signing. `reinvite` gives a frozen group new keys.
- Rust app: relay boxes (`init --relay`, `quorum run`). A box relays and counts as online but cannot
  send, receive or kill, and does not count towards a new epoch. With 3 boxes and threshold 5, any 4
  people can talk.
- Rust app: a relay that lies about its share, a replayed frame or a malformed header cannot block or
  repeat a message, or crash the app.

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
quorum init E:\ --name A [--yubikey]   # choose the start password; writes E:\data.bin
quorum start E:\ [--yubikey]           # asks the start password, then a prompt; 'help' lists commands
```

With `--yubikey`, install [YubiKey Manager](https://www.yubico.com/support/download/yubikey-manager/)
(`ykman`). `init` puts a new secret in the key's OTP slot 2 (anything there is overwritten) and checks
it with one touch. Every later unlock needs the same key.

`lock` saves, wipes the keys from memory and quits. A wrong password is refused after a 2-second wait.
Set a duress password straight after `init` with `duress`.

### The mailbox server

One member (or a cheap always-on machine) runs the drop behind Tor:

```bash
quorum drop --listen 127.0.0.1:7000
```

and adds to `torrc`:

```
HiddenServiceDir /var/lib/tor/quorum/
HiddenServicePort 7000 127.0.0.1:7000
```

After restarting Tor, `/var/lib/tor/quorum/hostname` holds the .onion address. Every member needs Tor
running (the tor service on port 9050, or Tor Browser on 9150).

### Setting up a group remotely

```
A> set drop <address>.onion:7000
A> invite board 7 5                  # prints an invite line; send it to each member over Signal
B> accept <the invite line>          # every member
A> setup                             # when all cards are in: shows the roster and fingerprint
B> setup                             # everyone compares the fingerprint on a call, types yes
A> setup                             # host joins once every signature is in
B> setup                             # everyone joins
```

After a freeze, `reinvite <group> <members> <threshold>` runs the same steps for new keys.

### A relay box

```
quorum init /media/quorum --name box1 --relay
quorum run /media/quorum             # asks the start password once, then relays until stopped
```

`pilot/relay-box-setup.sh` sets up a Raspberry Pi or Linux machine for this, with SSH over Tor for
unlocking after a reboot. A roster must have fewer boxes than its threshold.

### Setting up a group (in person)

```
quorum group-id "board"                         # prints board-xxxxxxxx; use it below
A> card board-xxxxxxxx card-A.json              # every member, on their own stick
$ quorum propose roster.json --threshold 5 card-*.json   # one laptop
A> sign roster.json                             # every member: check the fingerprint, type yes
A> join roster.json                             # every member
A> set drop <address>.onion:7000                # every member
A> connect
A> send board-xxxxxxxx B the north gate at nine
B> inbox board-xxxxxxxx
```

A new epoch after a freeze works the same way with `propose ... --previous <old roster>`. Delete the
card and roster files afterwards; they hold names and public keys.

### Kill switch, duress, wipe

```
C> kill board-xxxxxxxx            # type KILL; the group is wiped here and the order goes to everyone
C> duress                         # set a duress password
C> wipe                           # type WIPE; destroys the whole stick
```

For a trial on one machine without Tor, set `QUORUM_ALLOW_DIRECT=1` and use `set drop 127.0.0.1:7000`.
`python3 tools/live_screenshots.py` runs seven sticks this way and writes the screenshots above.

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
  rs/src/crypto.rs    Rust: AES-256-GCM-SIV inside XChaCha20-Poly1305, HKDF, hybrid X25519 + ML-KEM-1024 seal
  rs/src/token.rs     Rust: the key holder (software keys kept in data.bin)
  rs/src/roster.rs    Rust: members, epochs, signatures, chained to the previous epoch
  rs/src/group.rs     Rust: freeze below threshold, form_group, rekey
  rs/src/setup.rs     Rust: cards, propose, sign (once per epoch), join
  rs/src/message.rs   Rust: send, relay, collect, open
  rs/src/kill.rs      Rust: signed kill orders
  rs/src/vault.rs     Rust: the encrypted data.bin, duress slot, crash-safe file key rotation, daily key ring
  rs/src/factor.rs    Rust: YubiKey HMAC-SHA1 through ykman
  rs/src/wire.rs      Rust: 16 KiB sealed frames
  rs/src/server.rs    Rust: the mailbox server
  rs/src/net.rs       Rust: Tor SOCKS5, heartbeats, sync, relaying, kill delivery
  rs/src/remote.rs    Rust: invite, accept, setup over the mailbox server
  rs/src/main.rs      Rust: the quorum program
  rs/tests/           Rust: 58 tests (protocol, vault, network and remote setup over localhost, ykman)
  pilot/              the pilot kit: server and relay box setup scripts, member quickstart, test plan, Tails guide
  tools/screenshots.py       regenerates the Python screenshots from the demo
  tools/live_screenshots.py  runs seven sticks and a mailbox server, writes the Rust screenshots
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
| `... is not an .onion address. Quorum only talks through Tor` | Use the drop's .onion address. For a LAN trial only, set `QUORUM_ALLOW_DIRECT=1`. |
| `cannot run ykman ... Install YubiKey Manager` | Install it, or set `QUORUM_YKMAN` to its path. |
| `the YubiKey answered differently than expected` | `init --yubikey` could not confirm the key's HMAC. Nothing was written; try another key or go without `--yubikey`. |
| `this stick already signed another roster for epoch N` | Two different rosters were proposed for the same epoch. Agree on one; this stick signs only that. |
| `kill order for old epoch` | The order came from an epoch this stick has moved past. Kill orders must come from a current member. |
| `the mailbox server is out of reach` after `kill` | The order is kept on the stick and sent at the next sync. |
| `setup` keeps saying `waiting, 3 of 7 cards` | Not everyone has run `accept` yet, or one typed the line wrong (it must be the whole line). |
| `the invite for ... has expired` | Invites last 7 days. `setup-cancel <group>` and invite again. |
| `... relay boxes for threshold ...` | A roster needs fewer relay boxes than its threshold. |
| `... is a relay box and cannot receive messages` | Send to a person; boxes only relay. |
| `sealed to a key this stick no longer has` | The frame was sealed to a rotating key destroyed more than 72 hours ago: a recording served again, or a sender away for days. Nothing to do; ask the sender to resend. |
| Unlocking takes several seconds or runs out of memory | The start password costs 1 GiB of memory. Close other programs; a relay box needs a Raspberry Pi with at least 2 GB. |
| `the SOCKS proxy refused` on Tails | `set socks 127.0.0.1:9050`; Tor Browser elsewhere uses 9150. See `pilot/tails.md`. |
| `wrong PIN` / `token is locked` | Unlock the token again; pulling the stick drops its keys from memory. |

## Notes

- Not audited. Do not trust it with real secrets yet; until then use Signal on locked-down phones.
- The program on the stick is not encrypted, only everything it stores. A computer has to read a
  program to start it, and Windows and macOS do not start one straight from memory. A seized stick
  shows that it carries this program and nothing about the member, the group or the messages.
  The program can be renamed to anything.
- Without `--yubikey`, the start password can be attacked offline once someone copies `data.bin`;
  Argon2id makes each guess cost 2 to 3 seconds and 1 GiB. Old copies of the file left in flash
  memory also still open with the old password. With a YubiKey neither works.
- YubiKey support is tested against a software stand-in and a fake `ykman`, not real hardware yet.
  `init --yubikey` checks the real key once before anything depends on it.
- Not yet done: keeping keys out of the swap file (mlock / VirtualLock), turning off Windows crash
  dumps, and heartbeats signed on the hardware key.
- Relays see who writes to whom and when (sender and recipient are in the signed header). They do not
  see content. The mailbox server sees which mailboxes are used together and when, though Tor hides
  who the members are.
- A 10-member group at threshold 5 could split into two halves that each sign a different next
  epoch; each stick signs only one roster per epoch, and a threshold of 6 rules it out.
- The Rust file and wire formats changed in 0.5 (ML-KEM-1024, two ciphers, rotating keys). Sticks
  made with 0.4 or earlier must be set up again, and every member of a group needs 0.5.
- Rosters gained member roles in 0.4; 0.3 sticks open fine, and their groups keep working.
- The Rust file format changed in 0.3 (vault v4 duress slot, roster chaining). Sticks made with 0.2
  must be set up again.
- The FileToken keeps keys in a file on the stick, sealed with the PIN. Someone with the stick and the
  PIN has the keys. A smart-card token (YubiKey 5.7+ or Nitrokey 3, which do X25519 and Ed25519 on the
  chip) keeps them from ever leaving the hardware. `token.py` is the interface to replace:
  `present`, `sign`, `dh`, `rotate`.
- Python cannot reliably wipe memory, so a rotated key can linger in RAM until the process exits.
- A member left out of a key round cannot rejoin that group yet, remotely or in person; start a new
  group for them.
- Roadmap, in order: the pilot (see `pilot/`), a remote-unlock helper for relay boxes, Nitrokey and
  on-chip Ed25519/X25519 keys, MLS (RFC 9420) for group chats, a desktop app with a proper interface,
  then iOS and Android from the same Rust core, then an external audit.
- Licence: none chosen yet.

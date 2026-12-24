# Quorum pilot kit

Everything for a two-week trial with 7 people and 3 relay boxes, threshold
5. Nothing here is audited: use the pilot for test messages only, and keep
using Signal for anything real.

## What is in the kit

| File | For |
|---|---|
| `windows/quorum.exe` | Members on Windows 10 and 11 (x64) |
| `quorum-macos` (separate download) | Members on macOS (Intel and Apple silicon). Built in its own CI job, as GitHub's Mac machines are often busy; see `MACOS.txt` |
| `linux-x64/quorum` | A PC or VPS as server or relay box, and members on Tails or any 64-bit Linux |
| `linux-arm64/quorum` | A Raspberry Pi 4 or 5 (64-bit OS) as server or relay box |
| `server-setup.sh` | One command sets up the mailbox server behind Tor |
| `relay-box-setup.sh` | One command sets up a relay box, with SSH over Tor for unlocking |
| `member-quickstart.md` | The page to send every member |
| `tails.md` | Running Quorum from Tails, so malware on the computer sees nothing |
| `test-plan.md` | What to try, what should happen, and a column for results |
| `how-it-works.md` | One message from start to end, tampering, the kill switch |
| `relay-boxes.md` | Why relay boxes, what they can and cannot do, where to put them |

## People

- Coordinator (you): hosts the group, runs the setup call, collects results.
- Server host: one person with an always-on Linux machine or VPS.
- Box owners: three people (or two plus a VPS) who keep a relay box running.
- Members: everyone, the above included. Seven people in all.

## Shopping list

| Item | Count | Each | Total |
|---|---|---|---|
| YubiKey 5 (NFC or C) | 7 | about €55 | about €385 |
| USB stick, 16 GB or more | 10 | about €8 | about €80 |
| Raspberry Pi 5 kit, 4 GB (board, case, power, 32 GB card) | 2 | about €110 | about €220 |
| Small VPS with 2 GB memory, 1 month (third box, or the server) | 1 | about €5 | about €5 |
| | | | about €690 |

Unlocking a stick costs 1 GiB of memory, so boxes need at least 2 GB.
Prices are rough retail estimates, not quotes. Without YubiKeys the pilot
still works, with a weaker stick (see `how-it-works.md`).

## Timeline

Day 0, coordinator and server host, about 1 hour:

1. Server: `sudo ./server-setup.sh linux-arm64/quorum` (or `linux-x64`).
   Note the .onion address it prints.
2. Each box owner: flash Raspberry Pi OS Lite (64-bit), then
   `sudo ./relay-box-setup.sh linux-arm64/quorum <your login>`.
3. Each box's stick, on the box itself (with `QUORUM_YK_NO_TOUCH=1` if it
   has a YubiKey, as nobody is there to touch it):

   ```
   quorum init /media/quorum --name box1 --relay
   quorum start /media/quorum
   box1> set drop <onion>:7000
   box1> lock
   ```

4. Coordinator: set up your own stick (member quickstart steps 1 to 4), then
   `set drop <onion>:7000` and `invite pilot 10 5`. Send the invite line to
   each member and box owner over Signal.

Day 1, everyone, a 45-minute video call:

1. Members follow `member-quickstart.md` up to `accept`. Box owners run
   `quorum start`, `accept <line>` on the box's stick.
2. Coordinator: `setup` until it shows the roster. Read the fingerprint and
   every name aloud. Everyone else: `setup`, compare, `yes`.
3. Coordinator: `setup` again to finish; then everyone `setup` to join.
4. Box owners: `lock`, then `quorum-box` to leave the relay running.
5. Everyone: `connect`, and send one test message.

Weeks 1 and 2: use it, fill in `test-plan.md`, tell the coordinator about
anything odd (never with message text).

Day 14: the last-day tests in `test-plan.md` end the pilot group with the
kill switch, then a 30-minute debrief.

## Safety rules for the pilot

- Test messages only. Not audited.
- Invite lines go over Signal or in person, never email or chat apps without
  end-to-end encryption.
- Do not reuse the pilot sticks or YubiKey slots for anything else afterwards:
  `wipe` them on the last day.
- Report a lost stick or YubiKey to the coordinator at once; the coordinator
  kills the group and starts a new one.

## Known gaps the pilot will show

- The programs are not code-signed, so Windows and macOS warn on first start.
- No graphical interface: everything is typed.
- A member left out of a key round (for instance after losing their stick)
  cannot rejoin that group; the coordinator starts a new one.
- Real Tor and real YubiKeys have not been tested before this pilot. Note
  every error exactly.

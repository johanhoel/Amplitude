# Quorum pilot: test plan

Pilot group: 7 people plus 3 relay boxes, threshold 5, so any 4 people
online (with the boxes) can send. Two weeks. Fill in the Result column; one
copy per tester, the coordinator merges them.

Never put message text, passwords or invite lines in this file.

## Setup day

| ID | Test | How | Expected | Result |
|---|---|---|---|---|
| S1 | Server comes up | `sudo ./server-setup.sh` on the server | Prints a .onion address | |
| S2 | Stick setup, Windows | `quorum.exe init ... --yubikey` | YubiKey blinks once, `Done.` | |
| S3 | Stick setup, macOS | `./quorum init ... --yubikey` | Same | |
| S4 | YubiKey check | During S2/S3 | No "answered differently" error | |
| S5 | Wrong password | `start`, type a wrong one | Refused after 2 seconds | |
| S6 | Duress set | `duress` | `duress password set` | |
| S7 | Remote setup | host `invite`, members `accept`, `setup` | All 10 `joined`, same fingerprint | |
| S8 | Fingerprint call | Host reads it aloud | Everyone confirms the same 16 characters | |
| S9 | Relay boxes | Box owners run `quorum-box` | `Running as box...` | |
| S10 | Setup time | Clock it | Under 45 minutes from invite to all joined | |

## Daily use, weeks 1 and 2

| ID | Test | How | Expected | Result |
|---|---|---|---|---|
| U1 | Delivery time | Note send and arrival time | Under 2 minutes with Tor | |
| U2 | Delivery rate | Count sent and arrived for your messages | 100% when enough are online | |
| U3 | Few online | Send with only 4 people online | Arrives (boxes cover the rest) | |
| U4 | Too few online | Send with 3 people online | Refused with a clear message | |
| U5 | Laptop closed | Close the lid mid-send, reopen | Message arrives later or send says so | |
| U6 | False freeze | Note any `FROZEN` and how many were really online | No freeze while 5 or more were online | |
| U7 | Box reboot | Unplug a box, plug in, unlock over SSH | Back to relaying within 5 minutes | |
| U8 | Stick pulled | Pull the stick while connected | App errors out; stick opens fine after | |
| U9 | YubiKey pulled | Pull the key, then `start` | Refused without the key | |
| U10 | Ease | Rate 1 to 5 each Friday | | |
| U11 | Key rotation | Keep sending over several days | Messages still arrive after each daily key change | |
| U12 | Back after a weekend | One member stays offline Friday to Monday, then sends | Arrives; note any `no longer has` errors | |
| U13 | Tails | One member uses `tails.md` for a week | Same results as on their usual computer | |

## Last day (in this order; it ends the pilot group)

| ID | Test | How | Expected | Result |
|---|---|---|---|---|
| L1 | Duress unlock | One volunteer unlocks with the duress password | Looks normal, `0 groups` | |
| L2 | Old password after duress | Same volunteer, real password | Refused | |
| L3 | Rekey | Host: `reinvite <group> 9 4` (the duress volunteer is out); the rest, box owners too, `accept` and `setup` | All join epoch 2 | |
| L4 | Epoch 2 works | Send a message after L3 | Arrives as before | |
| L5 | Kill switch | Coordinator: `kill <group>` | Every stick shows `KILLED` within 1 minute of its next sync | |
| L6 | After the kill | `groups` on each stick | Only a tombstone left | |
| L7 | Wipe | Everyone: `wipe` | `Wiped.` and the stick is empty | |

## What counts as success

- S7 works without anyone meeting, in under 45 minutes.
- U1 median under 2 minutes, U2 at 100%, no U6 false freezes.
- L5 reaches every stick.
- Nobody needed the coordinator more than twice in two weeks.

## Debrief questions

1. When did you want to send and could not? Why?
2. Which step of setup was unclear?
3. Would you trust this for something that matters, once audited? What
   would stop you?

# Relay boxes

## The problem they solve

A message needs `threshold` relays online besides the sender and the
recipient. With threshold 5 that is 7 people online at the same moment. In
practice laptops are closed most of the day, so most of the time nobody can
send.

A relay box is an always-on machine with its own stick. It sits in the
group's roster as a member with the role `relay`, heartbeats, and passes
shares on like any relay.

## How many people must be online to send

Threshold 5 (people needed online includes the sender and the recipient):

| Relay boxes in the group | People online to send | Group size limit |
|---|---|---|
| 0 | 7 | 10 people |
| 1 | 6 | 9 people + 1 box |
| 2 | 5 | 8 people + 2 boxes |
| 3 | 4 | 7 people + 3 boxes |
| 4 | 3 | 6 people + 4 boxes |

Rosters must have fewer boxes than the threshold, so 4 is the most with
threshold 5. Three boxes is a reasonable pilot setting: any 4 people can talk.

## What a box can and cannot do

Built and tested (`tests/remote.rs`):

- It relays shares and pieces, and counts as online for the freeze rule.
- It cannot receive a message: `send` to a box is refused, and a header
  addressed to one is rejected by every relay and recipient.
- It cannot send a message or a kill order.
- Its signature does not count towards a new epoch: a rekey needs
  `threshold` people from the previous epoch.
- It obeys kill orders from people, like any stick.

## What a seized box gives away

A box holds its own keys only. With them, someone who also recorded the
traffic can open that box's shares of the messages it relayed in the current
epoch. That is one Shamir share per message, which reveals nothing. Even all
boxes together, plus every other relay, still lack P, the half of the
message key that only the recipient's key can recover. A box never makes a
message readable.

What boxes do weaken is the freeze rule. The rule asks for `threshold`
members online, and boxes are always online, so the people side of the
group can drop lower before the group freezes. With 3 boxes and threshold 5,
the group stays unfrozen with only 2 people online. The cap of fewer boxes
than the threshold keeps at least one person in that count.

## Unlocking a box after a power cut

A box asks for its start password once at start. After a reboot it stays
offline until its owner unlocks it again. Options, best first:

1. The owner logs in over SSH through a Tor onion address and types the
   password (`pilot/relay-box-setup.sh` sets this up). Nothing secret is
   stored on the box.
2. The owner unlocks it in person. Fine for a box at home.
3. Storing the password on the box. Not supported, on purpose: a seized box
   would then open itself.

A YubiKey on a box needs `QUORUM_YK_NO_TOUCH=1` at `init`, since nobody is
there to touch it. It still stops a copied stick from being opened.

## Where to put boxes

| Where | Cost | For | Against |
|---|---|---|---|
| Raspberry Pi 5 at a member's home | about €90 once, plus about €5 a year in power | Owner controls it; different homes, different networks | Home internet outages; someone has to unlock it after power cuts |
| A small VPS | about €5 a month | Always up, fast | The provider can read its memory, so the box's keys; payment links it to a person |
| Old laptop at a member's home | €0 | Free | Power, noise, more to go wrong |

For the pilot: 2 Raspberry Pis in two members' homes, plus 1 VPS, so no
single place holds all boxes. Use the same machine as the mailbox server for
one of the boxes only if nothing else is available; that puts two roles in
one place.

## Not built yet

- A remote-unlock helper with a status page.
- Boxes heartbeat with keys from the stick, like every member: a running box
  counts as online whether or not its YubiKey is present.
- Automatic restart of `quorum run` after a crash is left to systemd or the
  owner; the box keeps its state on the stick after every change.

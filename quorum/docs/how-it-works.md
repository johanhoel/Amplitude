# How Quorum works, from start to end

This follows one message through the Rust app (`rs/`, version 0.4): how the
group is set up, how A writes to B, how the relays pass it on, how B reads it,
what happens when someone tampers with any part of it, and how the kill switch
reaches every stick. File names point at the code that does each step.

The example group has seven members, A to G, with threshold 5. Ten members
work the same way.

## The parts

Each member has three things:

- A USB stick with the `quorum` program and one encrypted file, `data.bin`.
  The file holds the member's name, one key pair per group, each group's
  roster history and received messages, and the mailbox server address.
  Nothing in it is readable without the start password (`vault.rs`).
- Optionally a YubiKey. Its answer to a challenge is mixed into the key that
  opens `data.bin`, so a copy of the file is useless without the YubiKey
  (`factor.rs`).
- Tor, running on the computer. All traffic goes through it.

The group shares one thing: a mailbox server ("the drop", `server.rs`),
reachable only as a Tor .onion address. It stores fixed-size sealed frames
for up to 14 days and hands them out. It never holds a key and cannot open
anything it stores.

Sticks never connect to each other. Every member only ever talks to the drop,
through Tor.

## Keys

Every member has, per group:

- An identity key (Ed25519) for signing. It stays the same across epochs.
- An encryption key pair made of two halves: X25519 and ML-KEM-1024. Anything
  sealed to a member uses both halves (`crypto.rs`, `seal`), so breaking it
  needs both broken. ML-KEM-1024 is the part that holds against a future
  quantum computer. This roster key is replaced at every rekey.
- Rotating encryption keys, of the same two halves: a new pair every 24 hours
  (see "Rotating keys" below).

Every symmetric encryption, from the stick file to a single share, runs two
ciphers with keys drawn apart by HKDF: AES-256-GCM-SIV inside,
XChaCha20-Poly1305 outside (`crypto.rs`, `aead_seal`). Reading anything needs
both broken. The two share no design: one is a block cipher with a polynomial
MAC, the other a stream cipher built from add, rotate and xor.

Groups do not share keys, so two groups on the same stick cannot be linked
by their keys.

## 1. Setting up the group

The group can meet in person, or set up remotely (section 10). In person,
all seven meet with their sticks (`setup.rs`).

1. Each member runs `quorum start <stick>`, types the start password, then
   `card <group-id> card-X.json`. The card holds the member's name and public
   keys, and the app prints a short card fingerprint.
2. One laptop runs `quorum propose roster.json --threshold 5 card-*.json`.
   It prints every card fingerprint, the roster fingerprint and the same
   fingerprint as a QR code.
3. Each member runs `sign roster.json`. The app lists the members, shows the
   fingerprint and QR code, and asks the member to type `yes` once it matches
   what everyone else sees. It then checks that the roster lists this stick's
   own keys (a swapped card is refused here) and signs.
4. Each member runs `join roster.json`. The app checks every signature and
   installs epoch 1.
5. Each member runs `set drop <address>.onion:7000`. The address is stored
   inside the encrypted file.

Checks that hold from here on:

- A roster is valid only if every member in it signed it (`roster.rs`,
  `verify`).
- A stick signs one roster per epoch. Asked to sign a different roster for
  the same epoch, it refuses, so nobody can collect signatures for two rival
  versions of the group.
- Every roster after epoch 1 carries the SHA-256 of the roster before it, and
  needs signatures from at least `threshold` members of that previous epoch,
  with the same identity keys.

## 2. Going online

`connect` starts a background loop. Every 15 to 25 seconds it:

- sends a signed heartbeat ("A is here, epoch 1, at time T, my current key is
  number 4 and reads ...") to every other member of every group;
- fetches everything waiting in this member's mailboxes and handles it;
- sends any kill order that could not be sent earlier.

A member counts as online for 180 seconds after its last valid heartbeat. A
heartbeat with a time more than 30 seconds in the future is refused, so
nobody can pre-sign "I am here" for later.

### Rotating keys

The roster fixes one encryption key per member for the whole epoch, which
can last months. If that key were the only one, a stick seized in June would
open every recording of that member's traffic since the epoch began.

So after it has read its mailboxes, each stick makes a fresh key pair once a
day (`vault.rs`, `rotate_keys`). The heartbeat announces it, with a number
that only goes up, under the member's signature. Everyone encrypts to the
newest key they have heard from that member: the outer frame, a relay's
share, the share forwarded to the recipient, and the pair. A key with a lower
number than one already heard is ignored, so a replayed heartbeat cannot
bring back an old key.

A retired private key is kept for 72 hours, for frames still on their way,
then destroyed. The roster's own encryption key goes the same way 72 hours
after the first rotating key replaces it. A stick seized today holds the keys
of the last three days and nothing older: recordings from before that stay
closed even with the stick and its start password.

Each seal carries a 4-byte tag, a hash of its one-time X25519 key and the key
it was made for. The recipient uses it to pick the right one of its few keys.
The tag is different for every seal, so the server cannot see when a key
changes.

Mailbox ids come from the identity key, not the encryption key, so a mailbox
stays the same through rotations.

## 3. A writes to B

`send <group> B the north gate at nine` (`message.rs`, `send`):

1. A's app checks the group is not frozen and that enough members are online.
   The relays are every online member except A and B. With all seven online
   that is C, D, E, F and G. At least 5 relays are needed.
2. It draws a random 32-byte secret S.
3. It runs the X25519 + ML-KEM-1024 encapsulation to B's newest key. That
   gives a second secret P, which only B's key can recover, and a short
   ciphertext of it ("pair") for B.
4. The message key is HKDF(S | P). The text is encrypted with the two
   ciphers under that key. The group, epoch, message id, sender and
   recipient are bound to the ciphertext as associated data.
5. The ciphertext is cut into 2 to 8 pieces of random length.
6. A header is built: group, epoch, a random 12-byte message id, from A, to B,
   threshold, the list of relays in order, the pair for B, and a SHA-256 of
   every piece. A signs the header with its identity key.
7. S is split with Shamir secret sharing into one share per relay. Any 5
   shares rebuild S; 4 or fewer say nothing about it. The share for the relay
   in position k of the header always has x = k + 1.
8. Each share is sealed to its relay's encryption key, bound to the header.
9. Each piece of ciphertext goes to `relays - threshold + 1` randomly chosen
   relays (here 5 - 5 + 1 = 1; with 8 relays, 4), so it survives that many
   relays going missing minus one.
10. Everything is packed into 16 KiB frames (`wire.rs`). Each frame is sealed
    to the member whose mailbox it goes to and padded with random bytes, so
    every frame on the wire is the same size. One padding frame goes to B as
    well, so the server sees every online member except the sender get mail.

A mailbox id is SHA-256(group, epoch, the member's identity key). The server
sees opaque 32-byte mailbox ids and 16 KiB blobs.

## 4. The relays

On its next fetch, relay C finds a frame, opens the outer seal with its own
key and finds "share for message X" (`message.rs`, `relay`):

1. C checks A's signature on the header, that the epoch is C's current epoch,
   that the group is not frozen, and that the header is well formed: the
   recipient is a member, the relay list has no duplicates and contains
   neither A nor B, the threshold matches the roster, the id is 24 hex
   characters, the piece count is 2 to 16.
2. C checks it is in the relay list, then opens its share with its key.
3. C seals the share to B, binds it to the header and C's name, signs it, and
   puts it in B's mailbox.

C also passes on any ciphertext pieces it was given, unopened.

C never sees the text. It holds one Shamir share of S, which on its own
reveals nothing, and it has no way to get P.

## 5. B reads it

B's app collects what arrives for message X (`Collector` in `message.rs`):

1. For each forwarded share: A's signature on the header, the header checks
   above, the relay's signature on what it forwarded, the relay being in the
   header's relay list, and the share's x matching the relay's position in
   that list. Then B opens the share with its key.
2. Ciphertext pieces are kept until a header arrives; each one is accepted
   only if its SHA-256 matches the hash in the signed header.
3. Once B has 5 shares and every piece, it recovers P with its own key,
   rebuilds S from 5 shares, derives the key and decrypts. If a share was
   wrong, decryption fails and B tries the next set of 5 (every combination,
   at most 56 with 8 shares).
4. On success the text goes into B's inbox inside `data.bin`, and the message
   id is remembered so the same message is never shown twice.

Reading the message takes two things nobody else has together: 5 shares,
which only the relays' keys could open, and P, which only B's key can
recover.

## 6. Tampering, and what each attempt runs into

| Who tries | What they do | What stops it |
|---|---|---|
| Anyone on the network | Watch traffic | Tor hides who connects to the drop. Frames are sealed and all the same size. |
| The mailbox server | Read a frame | Every frame is sealed to one member's key (X25519 + ML-KEM-1024) and encrypted with two ciphers. |
| The mailbox server | Keep every frame and wait for a stick to be seized | The keys those frames were sealed to are destroyed three days after rotation. |
| The mailbox server | Change a frame | The seal is authenticated; a changed frame does not open and is dropped. |
| The mailbox server | Serve an old frame again | B remembers delivered message ids; a replay is dropped. |
| The mailbox server | Drop frames | Messages are delayed or lost. It cannot fake anything. Each piece travels through several relays. |
| A relay | Read the message | It holds one share of S and cannot get P. |
| Up to 4 relays together | Read the message | 4 shares reveal nothing about S, and P still needs B's key. |
| 5 or more relays together | Read the message | They rebuild S but still lack P, which needs B's key. |
| A relay | Forward a false share | The x is checked against its place in the header. A false y makes that set of 5 fail; B tries the other sets. |
| A relay | Forward a false ciphertext piece | Its SHA-256 does not match the signed header; B waits for an honest copy. |
| A relay | Pretend to be another relay | The forwarded share must carry the named relay's signature. |
| A member | Send a malformed signed header | Refused by the header checks before anything else is touched. |
| A member | Reuse another message's id | Each signed header is kept apart and tried on its own. |
| Anyone | Flood B with half messages | At most 1000 open messages, each dropped after an hour, at most 160 loose pieces each. |
| Anyone | Send in an old epoch | Refused: only the current epoch is accepted. |
| Someone who stole a stick | Open it | Needs the start password (Argon2id, 1 GiB per guess) and, if used, the YubiKey. |
| Someone who stole a stick and its password | Read old recordings | Only the last three days: older rotating keys and the roster key are gone. |
| Someone with a copy of `data.bin` | Guess passwords offline | With a YubiKey, impossible without the key. Without one, each guess costs Argon2id. |
| Someone forcing a member to unlock | Get the real data | The member types the duress password. The stick is emptied and opens as an ordinary empty stick. With a YubiKey, the key is reprogrammed too, so old copies of the file die. |

## 7. Freeze and rekey

If a member's app hears from fewer than `threshold` members of a group
(counting itself) after 4 minutes of listening, it freezes that group's
epoch. A frozen epoch never thaws. Sending and relaying stop.

The way out is a rekey, remotely with `reinvite` (section 10) or in person: each member makes a `card` again (new
encryption keys, same identity key), someone runs
`propose ... --previous <old roster>`, everyone signs and joins. The new
roster needs signatures from at least `threshold` members of the old epoch.
Old encryption keys are overwritten, so traffic recorded in the old epoch
cannot be opened with keys seized later. A member who was away is not in the
new epoch and rejoins at the next one.

## 8. The kill switch

Any single member can kill a group (`kill.rs`, `vault.rs`):

1. `kill <group>`, then type `KILL`.
2. The app signs a kill order (group, epoch, member, random nonce) with the
   member's identity key.
3. It removes the group's keys, roster and messages from `data.bin` and
   leaves a tombstone so the group can never be installed again.
4. It replaces the master key of `data.bin`. With a YubiKey, it also puts a
   new secret in the YubiKey, so old copies of the file that flash memory may
   keep can never be opened again. The new file is written beside the old
   one first, then the YubiKey is reprogrammed, then the file is renamed: if
   the stick or the YubiKey is pulled at any point, the stick still opens.
5. The order goes to every other member's mailbox. If the drop cannot be
   reached, the order stays in `data.bin` and goes out at the next sync.

Every member's app that fetches the order checks it against the newest
roster it holds: the signer must be a member of that epoch and the order must
be for that epoch or a later one. A member who was dropped at a rekey, or
whose old keys were seized, cannot kill the group. A valid order wipes the
group on that stick exactly as in steps 3 and 4. Other groups on the stick
are untouched.

`wipe` destroys the whole stick: the file is overwritten with random bytes
and deleted, and the YubiKey gets a new secret.

## 9. How the pieces connect

```
 member A's computer                                   member B's computer
 +---------------------+                               +---------------------+
 | quorum (on stick)   |                               | quorum (on stick)   |
 |  data.bin (sealed)  |                               |  data.bin (sealed)  |
 |  YubiKey (optional) |                               |  YubiKey (optional) |
 +----------+----------+                               +----------+----------+
            | Tor                                                 | Tor
            v                                                     v
        +---+-----------------------------------------------------+---+
        |              mailbox server (.onion, the drop)              |
        |      fixed 16 KiB sealed frames, one mailbox per member     |
        +---+-------------+-------------+-------------+-------------+-+
            ^             ^             ^             ^             ^
            | Tor         | Tor         | Tor         | Tor         | Tor
         relay C       relay D       relay E       relay F       relay G
```

A puts shares and pieces in C to G's mailboxes. C to G fetch, open their
share, re-seal it to B and put it in B's mailbox. B fetches and opens. Nobody
connects to anybody but the drop, and only through Tor.

## 10. Finding each other over the internet

Members never need each other's IP addresses. They need one thing: the
drop's .onion address, which is stored encrypted on every stick at setup.
The drop runs as a Tor hidden service, so its own location is hidden too, and
members can be anywhere.

Setting up remotely (`remote.rs`):

1. The host runs `invite board 7 5`. The stick makes the host's card and an
   invite line: the drop's address, the group id and a random 160-bit code,
   written as 8 groups of 4 letters and digits. The host sends that line to
   each member over a channel they already trust, such as Signal.
2. Each member runs `accept <line>`. Their stick makes a card and puts it in
   the host's setup mailbox. The mailbox id and the encryption key both come
   from the code, so the server cannot read the card, cannot add one, and
   cannot link the setup to the group's later mailboxes.
3. The host runs `setup`. Once every card is in, the stick builds the roster
   and shows it with the fingerprint.
4. Everyone gets on a call. The host reads the fingerprint and every name
   aloud. Each member runs `setup`, sees the same roster, and types `yes`
   only if it matches. The signatures go back to the host.
5. The host's `setup` collects every signature, joins, and sends the signed
   roster to all. Each member's `setup` checks every signature and joins.

The voice check is what makes this safe. Someone who stole the invite line
could send a card, but their name shows up in the roster everyone reads. A
dishonest host could give members different rosters, but then the
fingerprints differ on the call.

`reinvite <group> <members> <threshold>` runs the same steps for new keys, so
a frozen group can recover without meeting. A member who was left out of an
earlier key round cannot rejoin yet.

## 11. Relay boxes

A relay box is an always-on machine with its own stick, in the roster with
the role `relay`. It heartbeats and relays like any member, so fewer people
need to be online: with 3 boxes and threshold 5, any 4 people can send. It
cannot send, receive or kill, and its signature does not count towards a new
epoch. A seized box gives away one share per message it relayed, which
reveals nothing. `relay-boxes.md` has the details.

## 12. What it does not protect against yet

- It has not been audited. Until it is, use Signal for anything real.
- The server sees which mailboxes are used together and when. Tor hides who
  the members are, but timing can still show that a group is active.
- Groups of 10 with threshold 5 can in principle split into two halves of 5
  that each sign a different next epoch. Each stick signs only one, so this
  needs the group to split exactly in half. A threshold of 6 of 10 rules it
  out.
- Heartbeats are signed with keys in `data.bin`, not on the YubiKey, so a
  running app counts as online whether the YubiKey is plugged in or not.
- Keys can end up in the swap file; memory locking is not done yet. Running
  from Tails (`pilot/tails.md`) avoids this: Tails has no swap and wipes
  memory at shutdown.
- Rotating keys are destroyed only while Quorum runs. A stick that sat in a
  drawer for a month still holds the keys from its last three days of use
  until it next connects.
- A member who has been away for more than three days may encrypt to a key
  the recipient has already destroyed, if no newer heartbeat reached them.
  That message is lost and nobody is told. Their first sync normally brings
  the newer key, as heartbeats wait in the mailbox.
- Card and roster files written at setup are not encrypted. They hold names
  and public keys; delete them after `join`.
- The YubiKey support is tested against a software stand-in. `init --yubikey`
  checks once, with a touch, that the real key answers what Quorum computes,
  and refuses to go on if not.

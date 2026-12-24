# Quorum pilot: member quickstart

About 20 minutes, then a 15-minute group call. You need: the USB stick you
were given, a YubiKey if you have one, and the invite line from the host
(sent to you over Signal or in person, never by email).

## 1. Tor

Install Tor Browser from torproject.org, start it, press Connect and leave it
open while you use Quorum. Quorum talks only through it.

If you have a spare USB stick and a PC (not an Apple silicon Mac), consider
running Quorum from Tails instead: `tails.md` in the kit. Tails comes with
Tor, so skip this step.

## 2. Put the program on the stick

Copy from the kit to the stick:

- Windows: `windows/quorum.exe`
- macOS: `quorum` from the separate `quorum-macos` download (works on Intel and Apple silicon)

## 3. Set up your stick

Open a terminal in the stick's folder.

Windows (the stick is `E:` here; use your letter). Open the stick in
Explorer, then type `powershell` in the address bar and press Enter:

```
.\quorum.exe init E:\ --name Anna --yubikey
```

If Windows says it protected your PC: More info, then Run anyway. The program
is not code-signed yet.

macOS (the stick is `QSTICK` here; use its name). Terminal:

```
cd /Volumes/QSTICK
xattr -d com.apple.quarantine quorum
./quorum init /Volumes/QSTICK --name Anna --yubikey
```

Leave out `--yubikey` if you have none. With one, install YubiKey Manager
first (yubico.com) and touch the key when it blinks.

Choose a start password of at least 12 characters, four or five unrelated
words. There is no reset: forget it and the stick is lost.

Use a first name or a nickname as your name. The others see it.

## 4. Unlock and prepare

```
.\quorum.exe start E:\            (macOS: ./quorum start /Volumes/QSTICK)
Anna> set socks 127.0.0.1:9150
Anna> duress
```

`duress` sets a second password. If someone forces you to unlock the stick,
type that one: the stick empties itself and looks normal.

## 5. Join the group

```
Anna> accept <paste the whole invite line>
```

When the host says everyone has answered:

```
Anna> setup
```

You see every member's name and a fingerprint. On the group call, the host
reads the fingerprint aloud and everyone confirms. Type `yes` only if every
name is someone you know and your screen shows the same fingerprint. Then,
when the host says so:

```
Anna> setup
```

It says `joined`.

## 6. Use it

```
Anna> connect                           go online (keep the window open)
Anna> online <group>                    who is online
Anna> send <group> Bjorn see you at 3   send
Anna> inbox <group>                     read
Anna> lock                              save and quit
```

The group id is in `groups`. A message needs enough of the group online;
the relay boxes help.

## If something goes wrong

- `wrong start password`: retype. After a few tries, stop and tell the
  coordinator rather than guessing.
- `the mailbox server is out of reach`: check Tor Browser is open and
  connected, and that `set socks 127.0.0.1:9150` was done.
- `FROZEN`: too few members were online for a while. The group needs a new
  round of keys (`reinvite`); tell the coordinator.
- Anything else: write down the exact message and the time for the
  coordinator. Never send a screenshot that shows a message's text.

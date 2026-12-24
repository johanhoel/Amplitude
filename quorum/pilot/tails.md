# Running Quorum from Tails

Tails is a whole operating system on a USB stick. It starts from the stick,
sends everything through Tor, keeps nothing on the computer, and wipes the
memory when it shuts down. Running Quorum from it removes the biggest gap
Quorum has on its own: a Windows or macOS computer with malware on it sees
every message you type and read.

You need two USB sticks: one with Tails, one with Quorum. Keep them apart
when you are not using them.

Not tested on Tails yet. The steps below follow how Tails 6 works; report
anything that differs.

## What changes and what does not

| | Windows or macOS | Tails |
|---|---|---|
| Malware already on the computer | Sees everything | Gone: Tails does not start the installed system |
| Traces left on the computer | Swap, logs, recent files | None: no swap, nothing written to the disk |
| Memory after shutdown | Stays until overwritten | Wiped |
| Tor | You start Tor Browser | Always on |
| The Quorum stick, if seized | Same: start password, YubiKey, rotating keys | Same |
| Firmware or hardware implants | Not covered | Not covered |

## Requirements

- A 64-bit Intel or AMD computer with at least 4 GB of memory. Quorum's
  start password costs 1 GiB of memory per try, and Tails runs from memory.
- Apple silicon Macs (M1 and later) cannot run Tails. Intel Macs can.
- An 8 GB or larger USB stick for Tails, separate from the Quorum stick.

## 1. Make the Tails stick (once)

Follow the official guide at tails.net: download, check the download, and
write it to the stick with the tool the guide names. Do this on a computer
you trust.

At the first start, in the Welcome Screen, create Persistent Storage only if
you want the YubiKey software to stay installed (step 4). Quorum itself
needs none: everything it keeps is on the Quorum stick.

## 2. Put the Linux program on the Quorum stick (once)

Copy `linux-x64/quorum` from the kit to the Quorum stick, next to `data.bin`
if the stick is already set up. The same stick can carry `quorum.exe` and
the macOS program too.

## 3. Each time: start Tails and Quorum

1. Start the computer from the Tails stick. In the Welcome Screen press
   Start Tails.
2. Connect to Tor when Tails asks. Wait until it says Tor is ready: that is
   also when Tails sets the clock, and Quorum refuses heartbeats from a clock
   that is far off.
3. Plug in the Quorum stick and open it in Files. It appears under
   `/media/amnesia/` with the stick's name (`QSTICK` here; use yours).
4. Open a Terminal (Applications, Utilities, Terminal) and run:

```
cp /media/amnesia/QSTICK/quorum ~/quorum
chmod +x ~/quorum
~/quorum start /media/amnesia/QSTICK
```

The copy is needed because sticks formatted for Windows (FAT or exFAT) do
not let Linux run programs from them. The copy lives in memory and is gone
at shutdown.

5. The first time on Tails, point Quorum at Tails' own Tor:

```
Anna> set socks 127.0.0.1:9050
```

This is stored on the Quorum stick. When you go back to Windows or macOS
with Tor Browser, set it to `127.0.0.1:9150` again.

If Quorum says the SOCKS proxy refused, list the ports Tor listens on with
`ss -ltn | grep 127.0.0.1` and try the one that is not 9150 or 9151.

6. When done: `quit`, eject the Quorum stick in Files, then shut down Tails.

## 4. With a YubiKey

Tails does not include YubiKey Manager, which Quorum uses to talk to the
key.

1. In the Welcome Screen, under Additional Settings, set an administration
   password.
2. Turn on Additional Software in Persistent Storage.
3. In a Terminal: `sudo apt update && sudo apt install yubikey-manager`.
   Tails downloads it through Tor and asks whether to install it every time:
   choose Install Every Time.
4. Check with `ykman list` that the key shows up, then start Quorum as above.

Without Persistent Storage you would have to install it again after every
start.

## 5. Setting up a new stick on Tails

Works the same as on any computer, from step 3:

```
~/quorum init /media/amnesia/QSTICK --name Anna --yubikey
```

Then copy the program onto the stick (`cp ~/quorum /media/amnesia/QSTICK/`)
so it is there next time.

## Good habits

- Start Tails for Quorum sessions only, not for browsing at the same time.
- Shut down Tails by its menu, not by pulling the stick, so the memory wipe
  runs.
- Keep the Tails stick up to date: Tails tells you when an update is out.
- A computer that is not yours may have a hardware keylogger. Tails cannot
  see or stop that.

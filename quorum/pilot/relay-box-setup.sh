#!/usr/bin/env bash
# A Quorum relay box on Debian, Ubuntu or Raspberry Pi OS.
#
#   sudo ./relay-box-setup.sh linux-arm64/quorum <login user>
#
# Installs Tor, tmux and SSH, puts SSH behind a Tor onion address so the
# owner can unlock the box from anywhere after a reboot, and installs
# `quorum-box`, which starts (or reattaches to) the relay in tmux.
# The box's own stick is set up separately (see README.md). Safe to run again.
set -euo pipefail

BIN=${1:?"usage: sudo $0 <path to the quorum program> <login user>"}
OWNER=${2:?"usage: sudo $0 <path to the quorum program> <login user>"}
DIR=/var/lib/tor/quorum-ssh

[ "$(id -u)" = 0 ] || { echo "Run it with sudo."; exit 1; }
id "$OWNER" >/dev/null 2>&1 || { echo "No user $OWNER on this machine."; exit 1; }
"$BIN" group-id check >/dev/null 2>&1 || { echo "$BIN does not run here. Wrong file for this machine (arm64 vs x64)?"; exit 1; }

echo "== Installing Tor, tmux and SSH"
apt-get update -q
apt-get install -y -q tor tmux openssh-server
install -m 0755 "$BIN" /usr/local/bin/quorum

cat > /usr/local/bin/quorum-box <<'EOS'
#!/bin/sh
# Start the relay in tmux, or reattach if it runs. Detach with Ctrl+B then D.
STICK=${QUORUM_STICK:-/media/quorum}
[ -f "$STICK/data.bin" ] || { echo "No Quorum stick at $STICK (set QUORUM_STICK)."; exit 1; }
exec tmux new-session -A -s quorum "quorum run $STICK; echo; echo 'quorum run stopped. Enter closes this window.'; read x"
EOS
chmod 0755 /usr/local/bin/quorum-box

echo "== SSH over Tor, for unlocking after a reboot"
if ! grep -q "^HiddenServiceDir $DIR" /etc/tor/torrc; then
  printf '\n# quorum-ssh\nHiddenServiceDir %s/\nHiddenServicePort 22 127.0.0.1:22\n' "$DIR" >> /etc/tor/torrc
fi
systemctl enable --now ssh 2>/dev/null || systemctl enable --now sshd
systemctl restart tor
for _ in $(seq 60); do [ -s "$DIR/hostname" ] && break; sleep 1; done
[ -s "$DIR/hostname" ] || { echo "Tor did not publish the address. Check: journalctl -u tor"; exit 1; }

echo
echo "Done. To unlock the box from anywhere (Tor running on your computer):"
echo
echo "    ssh -o ProxyCommand='nc -x 127.0.0.1:9050 %h %p' $OWNER@$(cat "$DIR/hostname")"
echo "    quorum-box          # type the box's start password, then Ctrl+B D to leave it running"
echo
if ! sshd -T 2>/dev/null | grep -qi '^passwordauthentication no'; then
  echo "Next: SSH may still accept passwords. Add your SSH key to ~$OWNER/.ssh/authorized_keys,"
  echo "then set 'PasswordAuthentication no' in /etc/ssh/sshd_config and restart ssh."
fi

#!/usr/bin/env bash
# Quorum mailbox server ("the drop") on Debian, Ubuntu or Raspberry Pi OS.
#
#   sudo ./server-setup.sh linux-arm64/quorum     (Raspberry Pi)
#   sudo ./server-setup.sh linux-x64/quorum       (PC or VPS)
#
# Installs Tor, runs the drop as a locked-down systemd service on
# 127.0.0.1:7000, publishes it as a Tor onion service and prints the
# .onion address to give to the group. Safe to run again.
set -euo pipefail

BIN=${1:?"usage: sudo $0 <path to the quorum program for this machine>"}
PORT=${QUORUM_PORT:-7000}
DIR=/var/lib/tor/quorum-drop

[ "$(id -u)" = 0 ] || { echo "Run it with sudo."; exit 1; }
"$BIN" group-id check >/dev/null 2>&1 || { echo "$BIN does not run here. Wrong file for this machine (arm64 vs x64)?"; exit 1; }
command -v systemctl >/dev/null || { echo "This script needs systemd."; exit 1; }

echo "== Installing Tor"
apt-get update -q
apt-get install -y -q tor

echo "== Installing quorum to /usr/local/bin"
install -m 0755 "$BIN" /usr/local/bin/quorum
id quorum >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin quorum

cat > /etc/systemd/system/quorum-drop.service <<EOF
[Unit]
Description=Quorum mailbox server
After=network.target

[Service]
User=quorum
ExecStart=/usr/local/bin/quorum drop --listen 127.0.0.1:$PORT
Restart=always
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6
MemoryDenyWriteExecute=yes
LockPersonality=yes
# frames live in memory only; nothing is written to disk
StandardOutput=null

[Install]
WantedBy=multi-user.target
EOF

echo "== Publishing it as an onion service"
if ! grep -q "^HiddenServiceDir $DIR" /etc/tor/torrc; then
  printf '\n# quorum-drop\nHiddenServiceDir %s/\nHiddenServicePort 7000 127.0.0.1:%s\n' "$DIR" "$PORT" >> /etc/tor/torrc
fi

systemctl daemon-reload
systemctl enable --now quorum-drop
systemctl restart tor

for _ in $(seq 60); do [ -s "$DIR/hostname" ] && break; sleep 1; done
[ -s "$DIR/hostname" ] || { echo "Tor did not publish the address. Check: journalctl -u tor"; exit 1; }
systemctl is-active --quiet quorum-drop || { echo "The drop did not start. Check: journalctl -u quorum-drop"; exit 1; }

ONION=$(cat "$DIR/hostname")
echo
echo "Done. The group's mailbox server is:"
echo
echo "    $ONION:7000"
echo
echo "The host types this on their stick:   set drop $ONION:7000"
echo "Keep $DIR/ backed up: it is the address. Lose it and the group needs a new one."
echo "Frames are kept in memory for 14 days; a restart empties the mailboxes."

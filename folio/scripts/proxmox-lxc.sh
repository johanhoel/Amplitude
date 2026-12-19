#!/usr/bin/env bash
# Makes a Debian 13 container on a Proxmox VE host for trying Folio: creates the LXC
# (unprivileged, nesting and keyctl on, so Docker runs in it), installs Docker from
# docker.com, clones the Amplitude repository and adds the folio-test command.
#
# Run it as root in the Proxmox host shell (Datacenter > your node > Shell):
#   bash <(curl -fsSL https://raw.githubusercontent.com/johanhoel/Amplitude/claude/keen-ptolemy-evrkh9/folio/scripts/proxmox-lxc.sh)
#
# Running it again finds the container by its hostname, updates it and starts Folio again.
# Every setting has a default and can be changed with an environment variable:
#   CT_ID=150 CT_IP=192.168.1.x/24 CT_GW=192.168.1.1 bash proxmox-lxc.sh
set -euo pipefail

# Settings given on the command line are applied to an existing container too.
given_net=${CT_BRIDGE:+1}${CT_IP:+1}${CT_GW:+1}
given_size=${CT_CORES:+1}${CT_MEMORY:+1}${CT_SWAP:+1}

CT_ID=${CT_ID:-}                 # empty: the next free id
CT_HOSTNAME=${CT_HOSTNAME:-folio-test}
CT_CORES=${CT_CORES:-2}
CT_MEMORY=${CT_MEMORY:-4096}     # MB
CT_SWAP=${CT_SWAP:-1024}         # MB
CT_DISK=${CT_DISK:-20}           # GB
CT_BRIDGE=${CT_BRIDGE:-vmbr0}
CT_IP=${CT_IP:-dhcp}             # dhcp, or an address with its prefix (then set CT_GW too)
CT_GW=${CT_GW:-}
CT_STORAGE=${CT_STORAGE:-}       # empty: the first active storage that takes containers
TPL_STORAGE=${TPL_STORAGE:-}     # empty: the first active storage that takes templates
SSH_KEYS=${SSH_KEYS:-}           # optional authorized_keys file for root in the container
REPO_URL=${REPO_URL:-https://github.com/johanhoel/Amplitude.git}
REPO_BRANCH=${REPO_BRANCH:-claude/keen-ptolemy-evrkh9}

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nError: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run this as root on the Proxmox host."
for c in pct pveam pvesm pvesh; do
  command -v "$c" >/dev/null || die "$c not found. This script runs on a Proxmox VE host, not inside a VM or container."
done

net="name=eth0,bridge=$CT_BRIDGE,ip=$CT_IP"
[ -z "$CT_GW" ] || net="$net,gw=$CT_GW"

# Is there a container with this hostname already, on any node of the cluster?
found=$(pvesh get /cluster/resources --type vm --output-format json | perl -MJSON::PP -e '
  my $h = shift; local $/; my $l = decode_json(<STDIN>);
  for (@$l) { if (($_->{type} // "") eq "lxc" && ($_->{name} // "") eq $h) { print "$_->{vmid} $_->{node}\n"; last } }
' "$CT_HOSTNAME")
CT_PASSWORD=""

if [ -n "$found" ]; then
  read -r CT_ID found_node <<<"$found"
  [ "$found_node" = "$(uname -n)" ] \
    || die "container $CT_ID ($CT_HOSTNAME) is on node $found_node. Run this script in that node's shell."
  say "Container $CT_ID ($CT_HOSTNAME) exists; updating it"
  lock=$(pct config "$CT_ID" | awk '/^lock:/ { print $2 }')
  running=$(grep -c running <<<"$(pct status "$CT_ID")" || true)
  if [ -n "$lock" ] && [ "$running" = 0 ]; then
    die "container $CT_ID is locked ($lock). Wait for the backup, snapshot or migration to finish, or clear a stale lock with: pct unlock $CT_ID"
  fi
  changed=""
  if [ -n "$given_net" ]; then pct set "$CT_ID" --net0 "$net"; changed=1; fi
  if [ -n "$given_size" ]; then pct set "$CT_ID" --cores "$CT_CORES" --memory "$CT_MEMORY" --swap "$CT_SWAP"; changed=1; fi
  if [ "$running" = 0 ]; then
    pct start "$CT_ID"
  elif [ -n "$changed" ]; then
    say "Restarting container $CT_ID so the new settings apply"
    pct reboot "$CT_ID"
  fi
else
  [ -n "$CT_ID" ] || CT_ID=$(pvesh get /cluster/nextid)
  if pct status "$CT_ID" >/dev/null 2>&1 || qm status "$CT_ID" >/dev/null 2>&1; then
    die "id $CT_ID is taken. Pick another with CT_ID=<id>."
  fi

  first_active() { pvesm status --content "$1" 2>/dev/null | awk 'NR > 1 && $3 == "active" { print $1; exit }'; }
  [ -n "$CT_STORAGE" ] || CT_STORAGE=$(first_active rootdir)
  [ -n "$TPL_STORAGE" ] || TPL_STORAGE=$(first_active vztmpl)
  [ -n "$CT_STORAGE" ] || die "no active storage takes containers. Set CT_STORAGE."
  [ -n "$TPL_STORAGE" ] || die "no active storage takes templates. Set TPL_STORAGE."

  say "Finding the Debian 13 template"
  pveam update >/dev/null || true
  TPL=$(pveam available --section system | awk '$2 ~ /^debian-13-standard_.*_amd64\.tar\.zst$/ { print $2 }' | sort -V | tail -n 1)
  [ -n "$TPL" ] || die "no debian-13-standard template in 'pveam available'. Run 'pveam update' and check the host's internet access."
  if ! grep -qF "$TPL" <<<"$(pveam list "$TPL_STORAGE")"; then
    say "Downloading $TPL to $TPL_STORAGE"
    pveam download "$TPL_STORAGE" "$TPL"
  fi

  CT_PASSWORD=$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20 || true)
  # shellcheck disable=SC2054  # the commas belong to the pct values, not to the array
  args=(
    --hostname "$CT_HOSTNAME" --ostype debian --unprivileged 1
    --features nesting=1,keyctl=1
    --cores "$CT_CORES" --memory "$CT_MEMORY" --swap "$CT_SWAP"
    --rootfs "$CT_STORAGE:$CT_DISK"
    --net0 "$net"
    --onboot 1 --timezone host
    --password "$CT_PASSWORD"
    --description "Folio test container, made by folio/scripts/proxmox-lxc.sh"
  )
  if [ -n "$SSH_KEYS" ]; then
    [ -r "$SSH_KEYS" ] || die "cannot read SSH_KEYS file $SSH_KEYS."
    args+=(--ssh-public-keys "$SSH_KEYS")
  fi

  say "Creating container $CT_ID ($CT_HOSTNAME) on $CT_STORAGE: $CT_CORES cores, $CT_MEMORY MB, $CT_DISK GB"
  pct create "$CT_ID" "$TPL_STORAGE:vztmpl/$TPL" "${args[@]}"
  echo "Root password for container $CT_ID: $CT_PASSWORD   (shown only now; change it with: pct exec $CT_ID -- passwd)"
  pct start "$CT_ID"
fi

say "Waiting for the container's network"
for _ in $(seq 1 60); do
  pct exec "$CT_ID" -- getent hosts deb.debian.org >/dev/null 2>&1 && break
  sleep 2
done
pct exec "$CT_ID" -- getent hosts deb.debian.org >/dev/null 2>&1 \
  || die "container $CT_ID has no working DNS or network after 2 minutes. Run the script again with the right
CT_BRIDGE, CT_IP and CT_GW (it changes the existing container), or remove it with: pct destroy $CT_ID --purge"

# The setup that runs inside the container. Values from the host come first.
inner=$(mktemp)
trap 'rm -f "$inner"' EXIT
{
  printf 'REPO_URL=%q\nREPO_BRANCH=%q\n' "$REPO_URL" "$REPO_BRANCH"
  cat <<'INNER'
set -euo pipefail
# pct enter and pct exec give a PATH without /usr/local/bin, and pass the host's LANG,
# which the container may not have.
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
host_lang=${LANG:-}
export LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive GIT_TERMINAL_PROMPT=0

echo "== Updating Debian"
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold full-upgrade
apt-get install -y -q ca-certificates curl git locales

# Make the host's locale exist in the container, so programs stop warning about it.
case "$host_lang" in
  [a-z][a-z]_[A-Z][A-Z].UTF-8|[a-z][a-z]_[A-Z][A-Z].utf8)
    loc="${host_lang%%.*}.UTF-8"
    if ! grep -q "^$loc UTF-8" /etc/locale.gen; then
      echo "$loc UTF-8" >>/etc/locale.gen
      locale-gen >/dev/null
    fi
    ;;
esac

if ! command -v docker >/dev/null; then
  echo "== Installing Docker from download.docker.com"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  cat >/etc/apt/sources.list.d/docker.sources <<SRC
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: $VERSION_CODENAME
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
SRC
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker >/dev/null

echo "== Checking that Docker can run a container"
if ! out=$(docker run --rm hello-world 2>&1); then
  echo "$out" >&2
  grep -q ip_unprivileged_port_start <<<"$out" && exit 5
  exit 3
fi

echo "== Getting the repository ($REPO_BRANCH)"
if [ -d /opt/amplitude/.git ]; then
  git -C /opt/amplitude fetch -q origin "$REPO_BRANCH"
  git -C /opt/amplitude checkout -q -B "$REPO_BRANCH" FETCH_HEAD
else
  git clone -q --branch "$REPO_BRANCH" "$REPO_URL" /opt/amplitude
fi
mkdir -p /etc/folio-test
printf '%s\n' "$REPO_BRANCH" >/etc/folio-test/branch

cat >/usr/local/bin/folio-test <<'CMD'
#!/usr/bin/env bash
# folio-test: build Folio from the branch under test and run it on port 8070.
#   folio-test [up]       fetch the branch, build the image, (re)start Folio
#   folio-test code       print the setup code for /install
#   folio-test demo [--front-page]  add the demo pages, posts and pictures (folio demo) and list their addresses
#   folio-test cli ARGS   run any folio command in the container, e.g. folio-test cli migrate --status
#   folio-test logs       follow the server log
#   folio-test status     show the container, /healthz and the commit
#   folio-test down       stop and remove the container (the data volume stays)
#   folio-test reset      remove the container and its data volume
set -euo pipefail
export GIT_TERMINAL_PROMPT=0
REPO=/opt/amplitude
BRANCH=$(cat /etc/folio-test/branch)
NAME=folio-test
VOL=folio-test-data
PORT=8070
ip=$(hostname -I | awk '{ print $1 }')

setup_code() {
  local code
  code=$(docker exec "$NAME" folio setup-code 2>/dev/null) \
    || code=$(docker logs "$NAME" 2>&1 | { grep -i 'setup code' || true; } | tail -n 1)
  echo "${code:-No setup code found. The site may already be installed.}"
}

installed() {
  curl -fsS "http://127.0.0.1:$PORT/api/v1/install/status" 2>/dev/null | grep -q '"installed":true'
}

# The folio command in the container. umask 022, since docker exec may start it with 0000.
folio_cli() {
  if [ -t 0 ]; then
    docker exec -it "$NAME" sh -c 'umask 022 && exec folio "$@"' folio "$@"
  else
    docker exec -i "$NAME" sh -c 'umask 022 && exec folio "$@"' folio "$@"
  fi
}

case "${1:-up}" in
  up)
    git -C "$REPO" fetch -q origin "$BRANCH"
    git -C "$REPO" checkout -q -B "$BRANCH" FETCH_HEAD
    if [ ! -f "$REPO/folio/Dockerfile" ]; then
      echo "The branch has no folio/Dockerfile yet, so there is nothing to build. Run folio-test again after the next push."
      exit 1
    fi
    commit=$(git -C "$REPO" rev-parse --short HEAD)
    echo "== Building folio:test at $commit"
    docker build -t folio:test --build-arg FOLIO_COMMIT="$commit" "$REPO/folio"
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    docker run -d --name "$NAME" --restart unless-stopped --init \
      -p "$PORT:8070" -v "$VOL:/data" folio:test >/dev/null
    echo "== Waiting for /healthz"
    for _ in $(seq 1 60); do
      curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && break
      sleep 2
    done
    if ! curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then
      docker logs --tail 50 "$NAME"
      echo "Folio did not answer /healthz within 2 minutes. The log is above."
      exit 1
    fi
    echo
    echo "Folio $commit is running: http://$ip:$PORT/"
    if installed; then
      echo "The site is installed. Log in at http://$ip:$PORT/admin/"
    else
      echo "First visit: http://$ip:$PORT/install"
      setup_code
    fi
    ;;
  code) setup_code ;;
  demo) shift; folio_cli demo "$@" ;;
  cli)
    shift
    [ "$#" -gt 0 ] || { echo "Usage: folio-test cli <folio command>, e.g. folio-test cli migrate --status"; exit 2; }
    folio_cli "$@"
    ;;
  logs) docker logs -f --tail 200 "$NAME" ;;
  status)
    docker ps -a --filter "name=^$NAME$" --format '{{.Names}}  {{.Status}}  {{.Image}}'
    if h=$(curl -fs "http://127.0.0.1:$PORT/healthz"); then echo "$h"; else echo "/healthz does not answer"; fi
    git -C "$REPO" log -1 --format='%h %s (%cr)'
    ;;
  down) docker rm -f "$NAME" >/dev/null 2>&1 || true; echo "Stopped. The data volume $VOL stays." ;;
  reset)
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    docker volume rm "$VOL" >/dev/null 2>&1 || true
    echo "Container and data removed. folio-test up starts a fresh install."
    ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
CMD
chmod 0755 /usr/local/bin/folio-test
# A link in /usr/bin as well, because pct enter's PATH has no /usr/local/bin.
ln -sf /usr/local/bin/folio-test /usr/bin/folio-test

if [ -f /opt/amplitude/folio/Dockerfile ]; then
  /usr/local/bin/folio-test up || exit 4
else
  echo "== Folio is not on the branch yet. Run folio-test in the container after the next push."
fi
INNER
} >"$inner"

pct push "$CT_ID" "$inner" /root/folio-setup.sh --perms 0700
rc=0
pct exec "$CT_ID" -- bash /root/folio-setup.sh || rc=$?

if [ "$rc" -eq 5 ]; then
  die "Docker cannot start containers in this LXC (the AppArmor and runc bug around ip_unprivileged_port_start).
Update the Proxmox host first: apt update && apt full-upgrade, then run this script again.
If it still fails, the workaround (it turns AppArmor off for this one container) is:
  echo 'lxc.apparmor.profile: unconfined' >> /etc/pve/lxc/$CT_ID.conf && pct reboot $CT_ID
and then run this script again."
fi
[ "$rc" -eq 0 ] || [ "$rc" -eq 4 ] || die "the setup inside container $CT_ID failed (exit $rc). The output above says where."

ip=$(pct exec "$CT_ID" -- hostname -I | awk '{ print $1 }')
say "Done"
echo "Container:  $CT_ID ($CT_HOSTNAME), address $ip"
if [ -n "$CT_PASSWORD" ]; then
  echo "Root login: root / $CT_PASSWORD   (change it with: pct exec $CT_ID -- passwd)"
else
  echo "Root login: the password from the first run, or set a new one with: pct exec $CT_ID -- passwd"
fi
echo "Shell:      pct enter $CT_ID"
echo "Folio:      http://$ip:8070/   (in the container: folio-test, folio-test code, folio-test demo, folio-test logs, folio-test reset)"
if [ "$rc" -eq 4 ]; then
  echo
  echo "The container is ready, but Folio did not build or start (see above). That is the code under test, not the"
  echo "container: run folio-test in the container again after the next push."
fi

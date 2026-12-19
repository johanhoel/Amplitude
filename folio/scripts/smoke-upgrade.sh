#!/usr/bin/env bash
# Upgrade smoke test (PLAN 16.4): start the previous ghcr.io/johanhoel/folio:main image on a volume with demo
# content, then the new image on the same volume, and check that migrations ran and the demo pages still render.
#
#   scripts/smoke-upgrade.sh <new image, e.g. folio:ci>
#
# Skipped with a notice while no previous image exists: the publish job that pushes it arrives in P5.
set -euo pipefail

new_image="${1:?usage: smoke-upgrade.sh <image>}"
previous="ghcr.io/johanhoel/folio:main"

if ! docker pull --quiet "$previous" >/dev/null 2>&1; then
  echo "smoke-upgrade: no previous image $previous yet, skipped"
  exit 0
fi

echo "smoke-upgrade: found $previous; the upgrade check of $new_image is not implemented until P5" >&2
exit 1

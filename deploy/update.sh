#!/usr/bin/env bash
# Publish the newest version from GitHub (or from an uploaded folder).
# Usage on the server:  sudo bash /root/quizit/deploy/update.sh
# Your .env and data folder are kept. Live sessions in progress are interrupted, so update between events.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/quizloop/app
if [[ -d "$SRC/.git" ]]; then
  echo "==> Downloading the latest code from GitHub"
  git -C "$SRC" pull --ff-only
  # the script itself may have changed: run the fresh copy
  if [[ -z "${QUIZIT_UPDATED:-}" ]]; then QUIZIT_UPDATED=1 exec bash "$SRC/deploy/update.sh"; fi
fi
/usr/local/bin/quizloop-backup || true
rsync -a --delete --exclude node_modules --exclude data --exclude .env --exclude '.git' --exclude '.claude' "$SRC/" "$APP/"
chown -R quizloop:quizloop "$APP"
cd "$APP" && sudo -u quizloop npm ci --omit=dev --no-audit --no-fund
systemctl restart quizloop
sleep 2
systemctl --no-pager --lines=5 status quizloop

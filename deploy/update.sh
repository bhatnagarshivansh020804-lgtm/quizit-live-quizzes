#!/usr/bin/env bash
# Publish a new version after you upload changed files to the server.
# Usage (on the server, from the uploaded project folder):  sudo bash deploy/update.sh
# Your .env and data folder are kept. Live sessions in progress are interrupted, so update between events.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/quizloop/app
/usr/local/bin/quizloop-backup || true
rsync -a --delete --exclude node_modules --exclude data --exclude .env --exclude '.git' --exclude '.claude' "$SRC/" "$APP/"
chown -R quizloop:quizloop "$APP"
cd "$APP" && sudo -u quizloop npm ci --omit=dev --no-audit --no-fund
systemctl restart quizloop
sleep 2
systemctl --no-pager --lines=5 status quizloop

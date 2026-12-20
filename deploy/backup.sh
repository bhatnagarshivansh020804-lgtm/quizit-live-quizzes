#!/usr/bin/env bash
# Nightly copy of the data folder (quizzes, users, saved results). Keeps the last 14 days.
# Also copy /opt/quizloop/backups off the server now and then (see DEPLOY.md).
set -euo pipefail
DATA=/opt/quizloop/data
OUT=/opt/quizloop/backups
mkdir -p "$OUT"
tar -czf "$OUT/data-$(date +%F).tar.gz" -C "$DATA" .
find "$OUT" -name 'data-*.tar.gz' -mtime +14 -delete

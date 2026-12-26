#!/usr/bin/env bash
# Nightly PostgreSQL backup for Talenthub. Keeps the last KEEP_DAYS days.
# Cron (as root): 30 2 * * * /opt/talenthub/deploy/onprem/backup-postgres.sh >> /var/log/talenthub/backup.log 2>&1
set -euo pipefail

DB_NAME="${DB_NAME:-talenthub}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/talenthub}"
KEEP_DAYS="${KEEP_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
stamp="$(date +%Y-%m-%d_%H%M)"
file="$BACKUP_DIR/${DB_NAME}_${stamp}.dump"

sudo -u postgres pg_dump -Fc "$DB_NAME" > "$file"
echo "$(date -Is) backup ok: $file ($(du -h "$file" | cut -f1))"

find "$BACKUP_DIR" -name "${DB_NAME}_*.dump" -mtime +"$KEEP_DAYS" -delete

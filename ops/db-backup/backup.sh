#!/bin/sh
set -eu

: "${DATABASE_URL:?DATABASE_URL reference is missing}"
: "${S3_ENDPOINT:?S3_ENDPOINT reference is missing}"
: "${S3_BUCKET:?S3_BUCKET reference is missing}"
: "${AWS_DEFAULT_REGION:?Bucket region reference is missing}"
: "${AWS_ACCESS_KEY_ID:?Bucket access key reference is missing}"
: "${AWS_SECRET_ACCESS_KEY:?Bucket secret reference is missing}"
: "${BACKUP_PREFIX:?Backup prefix is missing}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
KEY="postgres/${BACKUP_PREFIX}/${STAMP}.dump"
FILE="/tmp/fbi-postgres-${STAMP}.dump"

DATABASE_NAME="$(psql --dbname="$DATABASE_URL" --set=ON_ERROR_STOP=1 --tuples-only --no-align --command='SELECT current_database()')"
[ -n "$DATABASE_NAME" ] || { echo "Unable to identify the source database." >&2; exit 1; }
echo "Starting PostgreSQL backup archive for database: $DATABASE_NAME"
# BACKUP_SCHEMA limits the backup to one schema, for hosts such as Supabase that
# keep their own system schemas in the same database.
pg_dump --dbname="$DATABASE_URL" --format=custom --compress=6 --no-owner --no-acl \
  ${BACKUP_SCHEMA:+--schema="$BACKUP_SCHEMA"} --file="$FILE"
test -s "$FILE"
pg_restore --list "$FILE" >/dev/null

aws s3 cp "$FILE" "s3://${S3_BUCKET}/${KEY}" \
  --endpoint-url "$S3_ENDPOINT" --region "$AWS_DEFAULT_REGION" --only-show-errors
SIZE="$(aws s3api head-object --bucket "$S3_BUCKET" --key "$KEY" \
  --endpoint-url "$S3_ENDPOINT" --region "$AWS_DEFAULT_REGION" \
  --query ContentLength --output text)"
case "$SIZE" in
  ''|*[!0-9]*) echo "Backup object size check returned an invalid value." >&2; exit 1 ;;
esac
if [ "$SIZE" -le 0 ]; then
  echo "Backup object is empty." >&2
  exit 1
fi

# Prove the backup can be restored: load it into a throwaway server inside this container.
RESTORE_DIR=/tmp/restore-test
rm -rf "$RESTORE_DIR"
mkdir -p "$RESTORE_DIR/socket"
chown -R postgres "$RESTORE_DIR" "$FILE"
gosu postgres initdb -D "$RESTORE_DIR/data" --encoding=UTF8 --locale=C --auth=trust >/dev/null
gosu postgres pg_ctl -D "$RESTORE_DIR/data" -w -l "$RESTORE_DIR/log" \
  -o "-c listen_addresses='' -k $RESTORE_DIR/socket" start >/dev/null
trap 'gosu postgres pg_ctl -D "$RESTORE_DIR/data" -m immediate stop >/dev/null 2>&1 || true' EXIT
gosu postgres createdb -h "$RESTORE_DIR/socket" restored
if pg_restore --list "$FILE" | grep -q ' SCHEMA - public '; then
  gosu postgres psql -h "$RESTORE_DIR/socket" -d restored -qc 'DROP SCHEMA public'
fi
gosu postgres pg_restore -h "$RESTORE_DIR/socket" --dbname=restored --no-owner --no-acl --exit-on-error "$FILE"
for TABLE in ${CHECK_TABLES:-users projects files}; do
  LIVE="$(psql --dbname="$DATABASE_URL" -tAc "SELECT count(*) FROM $TABLE")"
  COPY="$(gosu postgres psql -h "$RESTORE_DIR/socket" -d restored -tAc "SELECT count(*) FROM $TABLE")"
  echo "Restore test: $TABLE has $COPY rows in the backup, $LIVE live."
  if [ "$LIVE" -gt 0 ] && [ "$COPY" -eq 0 ]; then
    echo "Restore test failed: $TABLE is empty in the backup." >&2
    exit 1
  fi
done

# Keep the newest ${KEEP_BACKUPS} backups of this prefix, however old they are, so
# a job that was off for a while never deletes the only copies that are left.
KEEP="${KEEP_BACKUPS:-14}"
aws s3 ls "s3://${S3_BUCKET}/postgres/${BACKUP_PREFIX}/" \
  --endpoint-url "$S3_ENDPOINT" --region "$AWS_DEFAULT_REGION" \
  | awk '$4 ~ /^[0-9]+T[0-9]+Z\.dump$/ {print $4}' | sort -r | tail -n "+$((KEEP + 1))" \
  | while read -r OLD; do
      aws s3 rm "s3://${S3_BUCKET}/postgres/${BACKUP_PREFIX}/${OLD}" \
        --endpoint-url "$S3_ENDPOINT" --region "$AWS_DEFAULT_REGION" --only-show-errors
      echo "Removed old backup ${OLD}."
    done

echo "PostgreSQL backup verified and restored: s3://${S3_BUCKET}/${KEY} (${SIZE} bytes)."

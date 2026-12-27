# FBI Client File Studio PostgreSQL backup job

This directory is designed to run as a separate Railway service with this directory as its root.

- Image: built from the Dockerfile, which deliberately replaces the upstream PostgreSQL server entrypoint with the backup script.
- Job: creates a PostgreSQL 18 custom-format dump, validates its archive index with pg_restore, uploads it to the dedicated private backup bucket, and verifies the stored object has a non-zero size.
- Restore test: every run loads the dump into a throwaway server inside the container and checks the main tables. The run fails if that fails.
- Retention: keeps this job's newest 14 backups (`KEEP_BACKUPS`), whatever their age.
- Secrets: use Railway variable references; never hard-code credentials.
- Schedule: daily at 03:15 UTC after a successful first run. First-run validation can temporarily use every 5 minutes, then switch to the daily schedule.
- Scope: this backs up PostgreSQL data/metadata. It does not make a second copy of the original media bucket. Test media retrieval/restore separately.

Example Railway environment references:
- DATABASE_URL = ${{Postgres.DATABASE_URL}}
- S3_ENDPOINT = ${{fbi-cfs-backups.ENDPOINT}}
- S3_BUCKET = ${{fbi-cfs-backups.BUCKET}}
- AWS_DEFAULT_REGION = ${{fbi-cfs-backups.REGION}}
- AWS_ACCESS_KEY_ID = ${{fbi-cfs-backups.ACCESS_KEY_ID}}
- AWS_SECRET_ACCESS_KEY = ${{fbi-cfs-backups.SECRET_ACCESS_KEY}}
- BACKUP_PREFIX = fbi-client-file-studio

The job requires outbound access to Railway's private Postgres hostname and the S3-compatible bucket endpoint.

The nightly restore test covers the database only. It does not check the media files themselves.

## Second database: FBI Invoice Studio

The `invoice-db-backup` service in the FBI Invoice Studio Cloud project runs this same job for the live invoice database, which is hosted at Supabase (not the Railway Postgres in that project). It uses the same bucket with `BACKUP_PREFIX=fbi-invoice`, and also sets:
- BACKUP_SCHEMA = public
- CHECK_TABLES = app_state payroll_state moolre_payouts
- PGSSLROOTCERT = /etc/ssl/supabase-root-2021-ca.crt (the connection verifies Supabase's certificate; this root expires in April 2031)

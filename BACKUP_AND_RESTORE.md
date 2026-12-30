# RPSIT CONNECT — Backup & Restore Guide

See `infra/backups/backup_postgres.sh` and `infra/backups/RECOVERY_RUNBOOK.md` for executable scripts and drill steps.

## Backup Scope
1. **PostgreSQL Database:** Daily compressed custom-format dump (`pg_dump --format=custom --compress=9 --no-owner --no-privileges`).
2. **Private Storage:** Compressed archive of `STORAGE_LOCAL_ROOT` (attachments, voice drafts, generated CSV/XLSX/PDF reports) or bucket versioning when `STORAGE_PROVIDER=s3`.
3. **Integrity Verification:** SHA-256 checksums (`checksums_<STAMP>.sha256`) stored alongside encrypted backups.

## Restore Verification
1. Verify checksums: `sha256sum -c checksums_<STAMP>.sha256`
2. Restore to isolated DB: `pg_restore --clean --if-exists --no-owner -d rpsit_restore_test rpsit_db_<STAMP>.dump`
3. Confirm migration head (`0008_analytics_and_reports`) and test `/health/ready`.
4. Only mark backups operational after completing a successful restore drill on your target hosting environment.

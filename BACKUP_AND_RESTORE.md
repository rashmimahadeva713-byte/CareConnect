# SQLite Backup and Restore Procedure

CareConnect stores application data and persistent sessions in SQLite. Backups
must be made while the application is running and must use a SQLite-safe copy
method rather than copying a database file that is being written.

## Backup

1. Stop application writes, or use SQLite's backup API in an operator utility.
2. Confirm the exact database path from `DATABASE_PATH`.
3. Create a timestamped copy in a separate, encrypted storage location.
4. Include the `sessions` table in the backup; it is application data.
5. Record the CareConnect migration versions with the backup.
6. Test the backup by opening it in read-only mode and running
   `PRAGMA quick_check`.
7. Retain at least one clean pre-deployment and one recent backup.

Never copy `careconnect.db` directly while it is active. Never back up or share
database contents containing real passwords or personal information outside
approved encrypted storage.

## Restore

A restore is an operator recovery operation, not an application startup action.

1. Stop the CareConnect backend.
2. Create a forensic copy of the current database and uploads directory.
3. Move the application database out of service before replacing it.
4. Restore the chosen SQLite backup to a separate temporary path.
5. Run read-only integrity and foreign-key checks:
   - `PRAGMA integrity_check`
   - `PRAGMA foreign_key_check`
6. Start CareConnect with `DATABASE_PATH` pointed to the restored temporary
   database and verify the expected application behavior.
7. Promote the restored database and restart only after the verification is
   approved.

Do not execute a restore automatically. Do not overwrite a live database.
Database uploads are stored separately under `UPLOAD_DIR`; restore that directory
at the same time as the database so donation image references remain valid.

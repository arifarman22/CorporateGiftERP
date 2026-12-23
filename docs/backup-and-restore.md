# Backup and restore

`npm run backup` writes one encrypted file with the whole database, attachments included. It can run while people work.

## Set up once

1. Run `npm run keys -- backup` and put the printed `BACKUP_KEY` line in `.env`.
2. Keep a copy of `BACKUP_KEY` **and** `JWT_PRIVATE_KEY` in a password manager, away from the server.
   - Without `BACKUP_KEY` no backup can be opened.
   - Without `JWT_PRIVATE_KEY` the restored two-factor logins do not work and must be reset.
3. Set `BACKUP_DIR` to a folder that is copied to another machine or cloud storage. A backup on the same disk as the server does not survive losing that disk.

`BACKUP_KEEP_DAYS` (default 30) decides when old backups are removed. They are removed only after a new backup succeeded.

## Run it every day

The scheduler must alert someone when the command fails (exit code 1).

Linux (cron, 02:00):

```
0 2 * * * cd /srv/pharma-logics-erp && npm run backup >> /var/log/pharma-backup.log 2>&1
```

Windows (Task Scheduler, 02:00):

```
schtasks /Create /SC DAILY /ST 02:00 /TN "Pharma Logics backup" /TR "cmd /c cd /d F:\pharma-logics-erp && npm run backup >> backups\backup.log 2>&1"
```

## Restore, and the monthly restore test

A restore never touches the live database. It goes into a new, empty one.

1. Create an empty PostgreSQL database.
2. Check out the version of the code the backup was made with.
3. Create the tables in it: run `npm run db:deploy` with `DATABASE_URL` and `DIRECT_URL` pointing at the **new** database. Do not run the seed.
4. Set `RESTORE_DATABASE_URL` to the same database and run `npm run restore -- backups/<file>.plbackup`.

The command compares every table with the checksums in the backup and saves nothing if one differs. After a real loss, point `DATABASE_URL` and `DIRECT_URL` at the restored database and restart the app. After a test, delete the test database.

## Lost authenticator

An owner can reset another user under Administration › Users. If the only owner lost their phone, run this on the server:

```
npm run 2fa:reset -- <phone number>
```

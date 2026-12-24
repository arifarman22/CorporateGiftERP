/**
 * Daily backup: npm run backup
 * Uses DIRECT_URL (or DATABASE_URL), BACKUP_KEY, BACKUP_DIR (default ./backups) and
 * BACKUP_KEEP_DAYS (default 30). See docs/backup-and-restore.md.
 */
import "dotenv/config";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { backupKey, writeBackup } from "./backup-lib";

const NAME = /^pharma-logics-(\d{4}-\d{2}-\d{2})T\d{6}Z\.plbackup$/;

async function main() {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("Set DIRECT_URL or DATABASE_URL.");
  const keep = Number(process.env.BACKUP_KEEP_DAYS || 30);
  if (!Number.isInteger(keep) || keep < 1) throw new Error("BACKUP_KEEP_DAYS must be a whole number of days, 1 or more.");
  const dir = path.resolve(process.env.BACKUP_DIR || "backups");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `pharma-logics-${new Date().toISOString().replace(/:/g, "").replace(/\.\d+Z$/, "Z")}.plbackup`);
  const totals = await writeBackup(url, file, backupKey());
  const rows = Object.values(totals).reduce((t, x) => t + x.rows, 0);
  console.log(`Backup written: ${file} (${rows} rows, ${((await stat(file)).size / 1024).toFixed(0)} KB)`);
  // Old backups go only after a new one succeeded.
  const oldest = new Date(Date.now() - keep * 86_400_000).toISOString().slice(0, 10);
  for (const name of await readdir(dir)) {
    const day = NAME.exec(name)?.[1];
    if (day && day < oldest) {
      await rm(path.join(dir, name));
      console.log(`Removed old backup ${name}`);
    }
  }
}

main().catch((error) => {
  console.error("BACKUP FAILED:", (error as Error).message);
  process.exit(1);
});

/**
 * Restore, or a restore test: npm run restore -- backups/<file>.plbackup
 * Writes only to RESTORE_DATABASE_URL, which must be a migrated database without data.
 */
import "dotenv/config";
import { backupKey, restoreBackup } from "./backup-lib";

async function main() {
  const file = process.argv[2];
  const url = process.env.RESTORE_DATABASE_URL;
  if (!file) throw new Error("Name the backup file: npm run restore -- backups/<file>.plbackup");
  if (!url) throw new Error("Set RESTORE_DATABASE_URL to the new, empty database.");
  const totals = await restoreBackup(url, file, backupKey());
  for (const [table, { rows }] of Object.entries(totals)) if (rows) console.log(`  ${table}: ${rows}`);
  console.log("Restored. Every table matches the checksums in the backup.");
}

main().catch((error) => {
  console.error("RESTORE FAILED:", (error as Error).message);
  process.exit(1);
});

/**
 * Encrypted logical backup of the whole database, and its restore.
 *
 * File: 12-byte IV, AES-256-GCM(gzip(JSON lines)), 16-byte tag. The lines are a header, one
 * { t: table, r: row } per row and a footer with the count and SHA-256 of every table. All
 * tables are read in one snapshot, so the backup is consistent while people keep working.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, type Hash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rename, rm, stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import pg from "pg";

const FORMAT = "pharma-logics-backup/1";
const MIGRATIONS = "_prisma_migrations";
/** The migrations put our companies in: a new database holds them before anything is entered. */
const FROM_MIGRATIONS = "Company";
const BATCH_BYTES = 4 * 1024 * 1024;
const BATCH_ROWS = 500;

export type Totals = Record<string, { rows: number; sha256: string }>;

interface Table {
  name: string;
  key: string[];
  hasFiles: boolean;
}

export function backupKey(): Buffer {
  const hex = process.env.BACKUP_KEY ?? "";
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("BACKUP_KEY is missing or not 64 hex characters. Run `npm run keys -- backup` and put it in .env.");
  return Buffer.from(hex, "hex");
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

async function connect(url: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
}

/** Tables in an order that satisfies the foreign keys (parents first). */
async function tablesOf(client: pg.Client): Promise<Table[]> {
  const { rows } = await client.query<{ name: string; key: string[] | null; files: boolean }>(`
    SELECT c.relname AS name,
      (SELECT array_agg(a.attname::text ORDER BY a.attnum) FROM pg_index i JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey) WHERE i.indrelid = c.oid AND i.indisprimary) AS key,
      EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.atttypid = 'bytea'::regtype) AS files
    FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace AND c.relname <> '${MIGRATIONS}' ORDER BY c.relname`);
  const { rows: links } = await client.query<{ child: string; parent: string }>(`
    SELECT c.relname AS child, p.relname AS parent FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
    WHERE k.contype = 'f' AND c.oid <> p.oid AND c.relnamespace = 'public'::regnamespace`);
  const waiting = new Map(rows.map((r) => [r.name, { name: r.name, key: r.key ?? [], hasFiles: r.files }]));
  const ordered: Table[] = [];
  while (waiting.size) {
    const ready = [...waiting.values()].filter((t) => !links.some((l) => l.child === t.name && waiting.has(l.parent)));
    if (!ready.length) throw new Error(`Tables refer to each other in a circle: ${[...waiting.keys()].join(", ")}`);
    for (const t of ready) {
      if (!t.key.length) throw new Error(`Table ${t.name} has no primary key.`);
      ordered.push(t);
      waiting.delete(t.name);
    }
  }
  return ordered;
}

/** Rows as JSON text in primary-key order; the text is identical on any server with the same data. */
async function* rowsOf(client: pg.Client, table: Table): AsyncGenerator<string> {
  const order = table.key.map((k) => `t.${q(k)}::text COLLATE "C"`).join(", ");
  await client.query(`DECLARE rows NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS r FROM ${q(table.name)} t ORDER BY ${order}`);
  for (;;) {
    // One attachment at a time keeps memory use small.
    const { rows } = await client.query<{ r: string }>(`FETCH ${table.hasFiles ? 1 : 500} FROM rows`);
    if (!rows.length) break;
    for (const row of rows) yield row.r;
  }
  await client.query("CLOSE rows");
}

async function migrationsOf(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(`SELECT migration_name AS name FROM ${q(MIGRATIONS)} WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`);
  return rows.map((r) => r.name);
}

/** Writes the backup beside its final name first, so an interrupted run never looks complete. */
export async function writeBackup(url: string, file: string, key: Buffer): Promise<Totals> {
  const client = await connect(url);
  const totals: Totals = {};
  const partial = `${file}.partial`;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const lines = async function* () {
      yield `${JSON.stringify({ format: FORMAT, createdAt: new Date().toISOString(), migrations: await migrationsOf(client) })}\n`;
      for (const table of await tablesOf(client)) {
        const hash = createHash("sha256");
        let rows = 0;
        for await (const r of rowsOf(client, table)) {
          hash.update(r).update("\n");
          rows++;
          yield `${JSON.stringify({ t: table.name, r })}\n`;
        }
        totals[table.name] = { rows, sha256: hash.digest("hex") };
      }
      yield `${JSON.stringify({ totals })}\n`;
    };
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const out = createWriteStream(partial, { mode: 0o600 });
    out.write(iv);
    await pipeline(Readable.from(lines()), createGzip(), cipher, out);
    const handle = await open(partial, "a");
    await handle.write(cipher.getAuthTag());
    await handle.sync();
    await handle.close();
    await rename(partial, file);
    return totals;
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  } finally {
    await client.end();
  }
}

async function* readBackup(file: string, key: Buffer): AsyncGenerator<string> {
  const { size } = await stat(file);
  if (size < 29) throw new Error("The backup file is incomplete.");
  const handle = await open(file, "r");
  const iv = Buffer.alloc(12);
  const tag = Buffer.alloc(16);
  await handle.read(iv, 0, 12, 0);
  await handle.read(tag, 0, 16, size - 16);
  await handle.close();
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const text = createGunzip();
  const done = pipeline(createReadStream(file, { start: 12, end: size - 17 }), decipher, text);
  done.catch((error) => text.destroy(error as Error));
  for await (const line of createInterface({ input: text, crlfDelay: Infinity })) yield line;
  // Throws when the file was changed or the key is wrong.
  await done;
}

/**
 * Restores into a database that has the same migrations and no data. Everything happens in
 * one transaction and is compared with the checksums in the backup before it is committed.
 */
export async function restoreBackup(url: string, file: string, key: Buffer): Promise<Totals> {
  const client = await connect(url);
  try {
    await client.query("BEGIN");
    const tables = await tablesOf(client);
    for (const t of tables.filter((t) => t.name !== FROM_MIGRATIONS)) {
      const { rowCount } = await client.query(`SELECT 1 FROM ${q(t.name)} LIMIT 1`);
      if (rowCount) throw new Error(`The target database is not empty (${t.name} has rows). Restore only into a new database.`);
    }
    // Nothing else is in the database, so these are untouched; those of the backup take their place.
    if (tables.some((t) => t.name === FROM_MIGRATIONS)) await client.query(`DELETE FROM ${q(FROM_MIGRATIONS)}`);
    let totals: Totals | undefined;
    let current = "";
    let batch: string[] = [];
    let bytes = 0;
    const { rows: selfLinked } = await client.query<{ name: string }>("SELECT DISTINCT c.relname AS name FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE k.contype = 'f' AND k.conrelid = k.confrelid");
    // A table that refers to itself (chart of accounts) goes in with one statement: its order does not matter then.
    const whole = new Set(selfLinked.map((r) => r.name));
    const flush = async () => {
      if (batch.length) await client.query(`INSERT INTO ${q(current)} SELECT * FROM jsonb_populate_recordset(NULL::${q(current)}, $1::jsonb)`, [`[${batch.join(",")}]`]);
      batch = [];
      bytes = 0;
    };
    let first = true;
    for await (const line of readBackup(file, key)) {
      const entry = JSON.parse(line) as { format?: string; migrations?: string[]; t?: string; r?: string; totals?: Totals };
      if (first) {
        first = false;
        if (entry.format !== FORMAT) throw new Error("This is not a Pharma Logics backup.");
        const target = await migrationsOf(client);
        if (target.join() !== entry.migrations!.join()) throw new Error(`The target database has other migrations than the backup (backup: ${entry.migrations!.join(", ")}). Check out the matching version and run \`npm run db:deploy\` on the target first.`);
      } else if (entry.totals) {
        totals = entry.totals;
      } else {
        if (!tables.some((t) => t.name === entry.t)) throw new Error(`Unknown table ${entry.t} in the backup.`);
        if (entry.t !== current) {
          await flush();
          current = entry.t!;
        }
        batch.push(entry.r!);
        bytes += entry.r!.length;
        if (!whole.has(current) && (bytes >= BATCH_BYTES || batch.length >= BATCH_ROWS)) await flush();
      }
    }
    await flush();
    if (!totals) throw new Error("The backup file is incomplete.");
    for (const table of tables) {
      const hash: Hash = createHash("sha256");
      let rows = 0;
      for await (const r of rowsOf(client, table)) {
        hash.update(r).update("\n");
        rows++;
      }
      const want = totals[table.name];
      if (!want || want.rows !== rows || want.sha256 !== hash.digest("hex")) throw new Error(`${table.name} does not match the backup after restoring; nothing was saved.`);
    }
    await client.query("COMMIT");
    return totals;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

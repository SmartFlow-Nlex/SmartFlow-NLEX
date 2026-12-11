// Read-only query runner. Every query runs inside BEGIN READ ONLY ... ROLLBACK, so the server refuses any write.
// Usage: tsx ro.ts <file.sql> [out.csv]   (run with cwd = Back-End so its .env is loaded; values are never printed)
import fs from "node:fs";
const dbPath = process.env.SF_DB_MODULE as string;
const { db } = await import(dbPath);
if (!db) { console.error("no database configured"); process.exit(2); }
const [sqlFile, outFile] = process.argv.slice(2);
const sql = fs.readFileSync(sqlFile, "utf8");
const client = await db.connect();
try {
  await client.query("BEGIN READ ONLY");
  await client.query("SET LOCAL statement_timeout = '600s'");
  const r = await client.query(sql);
  const rows = Array.isArray(r) ? r[r.length - 1].rows : r.rows;
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const esc = (v: unknown) => { const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [cols.join(","), ...rows.map((row: Record<string, unknown>) => cols.map((c) => esc(row[c])).join(","))].join("\n");
  if (outFile) fs.writeFileSync(outFile, csv + "\n"); else console.log(csv);
  console.error(`rows: ${rows.length}`);
} finally {
  await client.query("ROLLBACK").catch(() => {});
  client.release();
  await db.end();
}

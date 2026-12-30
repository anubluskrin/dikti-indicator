import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
import type { RawRow } from "@/types/data";

export type Snapshot = { rows: RawRow[]; columns: string[]; syncedAt: string };

type Kind = "number" | "boolean" | "string" | "mixed";
type Meta = { columns: string[]; syncedAt: string; file: string; kinds?: Kind[] };

const DIR = path.join(process.cwd(), "data", "snapshots");
const keyOf = (url: string) => createHash("sha256").update(url).digest("hex");
const sqlPath = (file: string) => `'${file.replace(/'/g, "''")}'`;
const isEmpty = (v: unknown) => v === "" || v === null || v === undefined;
const SQL_TYPE: Record<Kind, string> = { number: "DOUBLE", boolean: "BOOLEAN", string: "VARCHAR", mixed: "VARCHAR" };

// Kolom campuran disimpan sebagai teks JSON, supaya angka tetap bisa dibedakan dari teks.
function kindOf(values: unknown[]): Kind {
  const types = new Set(values.filter((v) => !isEmpty(v)).map((v) => typeof v));
  if (types.size === 0) return "string";
  if (types.size > 1) return "mixed";
  const [type] = types;
  return type === "number" || type === "boolean" || type === "string" ? type : "mixed";
}

async function query(sql: string) {
  const db = await DuckDBInstance.create(":memory:");
  const conn = await db.connect();
  try {
    return (await conn.runAndReadAll(sql)).getRowObjectsJson();
  } finally {
    conn.closeSync();
    db.closeSync();
  }
}

async function readMeta(key: string): Promise<Meta | null> {
  try {
    return JSON.parse(await readFile(path.join(DIR, `${key}.json`), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function saveSnapshot(sourceUrl: string, rows: RawRow[], columns: string[]): Promise<void> {
  if (!rows.length || !columns.length) throw new Error("Data kosong, snapshot lama dipertahankan");
  await mkdir(DIR, { recursive: true });

  const key = keyOf(sourceUrl);
  const previous = await readMeta(key);
  const file = `${key}-${randomUUID()}.parquet`;
  const tmpRows = path.join(DIR, `${file}.ndjson`);
  const tmpMeta = path.join(DIR, `${file}.meta`);

  const kinds = columns.map((column) => kindOf(rows.map((row) => row[column])));
  const lines = rows.map((row) =>
    JSON.stringify(
      Object.fromEntries(
        columns.map((column, i) => {
          const value = row[column];
          if (isEmpty(value)) return [`c${i}`, null];
          return [`c${i}`, kinds[i] === "mixed" ? JSON.stringify(value) : value];
        }),
      ),
    ),
  );
  const schema = kinds.map((kind, i) => `c${i}: '${SQL_TYPE[kind]}'`).join(", ");

  try {
    await writeFile(tmpRows, lines.join("\n"));
    await query(
      `COPY (SELECT * FROM read_json(${sqlPath(tmpRows)}, format = 'newline_delimited', columns = {${schema}})) ` +
        `TO ${sqlPath(path.join(DIR, file))} (FORMAT parquet)`,
    );
    const meta: Meta = { columns, syncedAt: new Date().toISOString(), file, kinds };
    await writeFile(tmpMeta, JSON.stringify(meta));
    await rename(tmpMeta, path.join(DIR, `${key}.json`));
  } finally {
    await rm(tmpRows, { force: true });
  }

  if (previous) await rm(path.join(DIR, previous.file), { force: true });
}

export async function getSnapshot(sourceUrl: string): Promise<Snapshot | null> {
  const meta = await readMeta(keyOf(sourceUrl));
  if (!meta) return null;

  const records = await query(`SELECT * FROM read_parquet(${sqlPath(path.join(DIR, meta.file))})`);
  const rows = records.map((record) =>
    Object.fromEntries(
      meta.columns.map((column, i) => {
        const value = record[`c${i}`] ?? "";
        const isMixed = meta.kinds?.[i] === "mixed" && value !== "";
        return [column, isMixed ? JSON.parse(value as string) : value];
      }),
    ),
  ) as RawRow[];

  return { rows, columns: meta.columns, syncedAt: meta.syncedAt };
}
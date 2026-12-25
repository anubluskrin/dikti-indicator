// Ukur sebelum vs sesudah middleware snapshot.
// Pakai: jalankan aplikasi di port 3000, isi experiments/sumber.txt (satu URL per baris), lalu:
//   node experiments/ukur.mjs
// Hasil: tabel Markdown di layar.
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import * as XLSX from "xlsx";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const N = Number(process.env.ULANG ?? 10);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function timed(fn) {
  const t = performance.now();
  const value = await fn();
  return [performance.now() - t, value];
}

// Parsing file besar bisa membuat koneksi lama ke aplikasi terputus; coba sekali lagi.
const api = (path, init) => fetch(APP + path, init).catch(() => fetch(APP + path, init));

async function download(url) {
  const res = await fetch(url);
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || type.includes("text/html")) throw new Error(`unduh gagal (${res.status}), cek izin berbagi`);
  return res.arrayBuffer();
}

// Meniru src/lib/spreadsheet-parser.ts (cara lama).
async function caraLama(url) {
  const id = url.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1];
  if (!id) throw new Error("URL tidak valid");
  const tab = url.match(/[#?&]sheet=([^&]+)/)?.[1];
  const gid = url.match(/[?&#]gid=(\d+)/)?.[1] ?? "0";
  const base = `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`;
  const buffer = await download(tab ? base : `${base}&gid=${gid}`);
  const book = XLSX.read(buffer, { type: "array" });
  const name = tab ? decodeURIComponent(tab) : book.SheetNames[0];
  if (!book.Sheets[name]) throw new Error(`tab "${name}" tidak ada`);
  return { rows: XLSX.utils.sheet_to_json(book.Sheets[name], { defval: "" }), bytes: buffer.byteLength, base };
}

const urls = (await readFile(new URL("sumber.txt", import.meta.url), "utf8"))
  .split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));

console.log("| # | Tab di file | Baris | Kolom | Unduhan | Sebelum (ms) | Sync (ms) | Sesudah (ms) | Respons | Data sama? |");
console.log("|---|---|---|---|---|---|---|---|---|---|");
for (const [i, url] of urls.entries()) {
  try {
    const before = [];
    let lama;
    for (let k = 0; k < 3; k++) {
      const [ms, value] = await timed(() => caraLama(url));
      before.push(ms);
      lama = value;
    }
    const tabs = XLSX.read(await download(lama.base), { type: "array", bookSheets: true }).SheetNames.length;

    const [syncMs, sync] = await timed(() =>
      api("/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) }));
    if (!sync.ok) throw new Error(`sync gagal (${sync.status})`);

    const after = [];
    let text;
    for (let k = 0; k < N; k++) {
      const [ms, value] = await timed(async () => {
        const res = await api(`/api/snapshot?url=${encodeURIComponent(url)}`);
        if (!res.ok) throw new Error(`snapshot gagal (${res.status})`);
        return res.text();
      });
      after.push(ms);
      text = value;
    }
    const baru = JSON.parse(text).rows;
    const beda = lama.rows.findIndex((row, r) => !isDeepStrictEqual({ ...row }, baru[r]));
    const sama = beda === -1 && lama.rows.length === baru.length ? "ya" : `TIDAK (baris data ke-${beda + 1})`;
    const kb = (b) => `${Math.round(b / 1024)} KB`;
    console.log(`| ${i + 1} | ${tabs} | ${lama.rows.length} | ${Object.keys(lama.rows[0] ?? {}).length} | ${kb(lama.bytes)} | ${median(before).toFixed(0)} | ${syncMs.toFixed(0)} | ${median(after).toFixed(0)} | ${kb(Buffer.byteLength(text))} | ${sama} |`);
  } catch (error) {
    console.log(`| ${i + 1} | GAGAL: ${error.message}${error.cause ? ` (${error.cause.code ?? error.cause.message})` : ""} |`);
  }
}
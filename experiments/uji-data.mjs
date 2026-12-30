// Catat jumlah tab, baris, kolom, lalu uji apakah data tetap sama setelah disimpan DuckDB + Parquet.
// Memakai fungsi asli di src/lib/snapshot/store.ts. Butuh Node 22.18 ke atas, tidak butuh server.
// Pakai: isi experiments/sumber.txt (satu URL atau path file .xlsx per baris), lalu:
//   node --no-warnings experiments/uji-data.mjs
// Yang dicetak hanya nama tab, nama kolom, dan jumlah. URL dan isi sel tidak dicetak.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

// Versi CommonJS, karena impor ESM "xlsx" tidak menyertakan XLSX.SSF.
const XLSX = createRequire(import.meta.url)("xlsx");
import { createRequire } from "node:module";

const daftar = (await readFile(new URL("sumber.txt", import.meta.url), "utf8"))
  .split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));

// Simpan di folder sementara agar data/ milik aplikasi tidak tersentuh.
const asal = process.cwd();
const sementara = await mkdtemp(path.join(tmpdir(), "uji-snapshot-"));
process.chdir(sementara);
const { saveSnapshot, getSnapshot } = await import("../src/lib/snapshot/store.ts");

async function ambil(sumber) {
  const id = sumber.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1];
  if (!id) return readFile(path.resolve(asal, sumber));
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`);
  if (!res.ok || (res.headers.get("content-type") ?? "").includes("text/html")) {
    throw new Error(`unduh gagal (${res.status}), cek izin berbagi`);
  }
  return Buffer.from(await res.arrayBuffer());
}

const isKosong = (v) => v === "" || v === null || v === undefined;
const sel = (teks) => String(teks).replace(/\|/g, "\\|").replace(/\s+/g, " ");
const nama = (list) => (list.length ? list.map((c) => `\`${sel(c)}\``).join(", ") : "-");

// Kolom yang selnya berformat tanggal: parser mengirimnya sebagai angka seri (mis. 45658).
function kolomTanggal(sheet, columns) {
  if (!sheet["!ref"]) return [];
  const area = XLSX.utils.decode_range(sheet["!ref"]);
  // Urutan kolom di sheet. Object.keys() memindahkan nama seperti "2024" ke depan.
  const judul = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false })[0] ?? [];
  return columns.filter((nama) => {
    const i = judul.findIndex((j) => String(j) === nama);
    if (i < 0) return false;
    for (let r = area.s.r + 1; r <= area.e.r; r++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c: area.s.c + i })];
      if (cell?.t === "n" && cell.z && XLSX.SSF.is_date(cell.z)) return true;
    }
    return false;
  });
}

console.log("| Sumber | Tab | Baris | Kolom | Kolom angka | Campuran angka dan teks | Angka tersimpan sebagai teks | Tanggal jadi angka | Simpan + baca (ms) | Data sama? |");
console.log("|---|---|---|---|---|---|---|---|---|---|");

const sudah = new Set();
let nomor = 0;
for (const sumber of daftar) {
  const kunci = sumber.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1] ?? sumber;
  if (sudah.has(kunci)) continue; // tautan ke tab lain dari file yang sama
  sudah.add(kunci);
  nomor++;

  let book;
  try {
    book = XLSX.read(await ambil(sumber), { type: "buffer", cellNF: true });
  } catch (error) {
    console.log(`| ${nomor} | GAGAL: ${error.code ?? error.message} |`);
    continue;
  }

  for (const tab of book.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(book.Sheets[tab], { defval: "" });
    if (!rows.length) {
      console.log(`| ${nomor} | ${sel(tab)} | 0 | - | - | - | - | - | - | tab kosong |`);
      continue;
    }
    const columns = Object.keys(rows[0]);
    const isi = columns.map((c) => rows.map((r) => r[c]).filter((v) => !isKosong(v)));
    const angka = columns.filter((_, i) => isi[i].length && isi[i].every((v) => typeof v === "number"));
    const campur = columns.filter((_, i) => isi[i].some((v) => typeof v === "number") && isi[i].some((v) => typeof v !== "number"));
    const teksAngka = columns.filter((_, i) => isi[i].some((v) => typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))));

    let hasil, ms = "-";
    try {
      const url = `${kunci}#${tab}`;
      const mulai = performance.now();
      await saveSnapshot(url, rows, columns);
      const snapshot = await getSnapshot(url);
      ms = (performance.now() - mulai).toFixed(0);
      const beda = columns.filter((c) => rows.some((r, n) => !isDeepStrictEqual(r[c], snapshot.rows[n]?.[c])));
      hasil = !beda.length && rows.length === snapshot.rows.length ? "ya" : `TIDAK: ${nama(beda)}`;
    } catch (error) {
      hasil = `GAGAL: ${sel(error.message.split("\n")[0]).slice(0, 80)}`;
    }
    console.log(`| ${nomor} | ${sel(tab)} | ${rows.length} | ${columns.length} | ${angka.length} | ${nama(campur)} | ${nama(teksAngka)} | ${nama(kolomTanggal(book.Sheets[tab], columns))} | ${ms} | ${hasil} |`);
  }

  // Nama kolom yang bisa mengganggu pembacaan.
  for (const tab of book.SheetNames) {
    const columns = Object.keys(XLSX.utils.sheet_to_json(book.Sheets[tab], { defval: "" })[0] ?? {});
    const aneh = columns.filter((c) => c.startsWith("__EMPTY") || c !== c.trim() || /\n/.test(c) || /^\d+$/.test(c));
    if (aneh.length) console.error(`Catatan sumber ${nomor}, tab ${tab}: nama kolom perlu dicek: ${aneh.map((c) => JSON.stringify(c)).join(", ")}`);
  }
}

process.chdir(asal);
await rm(sementara, { recursive: true, force: true });

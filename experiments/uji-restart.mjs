// Uji: apakah snapshot tetap ada setelah container dibuat ulang?
// Pakai: jalankan aplikasi dengan Docker, isi experiments/sumber.txt, lalu dari folder proyek:
//   node experiments/uji-restart.mjs
// Container dibuat ulang (bukan sekadar restart), sehingga data hanya bertahan jika volume bekerja.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as tunggu } from "node:timers/promises";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const PERINTAH = process.env.RESTART_CMD ?? "docker compose up -d --force-recreate iku-app";

const urls = (await readFile(new URL("sumber.txt", import.meta.url), "utf8"))
  .split("\n").map((s) => s.trim()).filter((s) => s.startsWith("https://docs.google.com/spreadsheets/"));
if (!urls.length) throw new Error("sumber.txt tidak berisi URL Google Sheets");

const baca = (url) => fetch(`${APP}/api/snapshot?url=${encodeURIComponent(url)}`);

async function sidik(res) {
  const { rows, syncedAt } = await res.json();
  return { syncedAt, rows: rows.length, hash: createHash("sha256").update(JSON.stringify(rows)).digest("hex") };
}

const sebelum = [];
for (const [i, url] of urls.entries()) {
  let res = await baca(url);
  if (res.status === 404) {
    await fetch(`${APP}/api/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) });
    res = await baca(url);
  }
  if (!res.ok) throw new Error(`sumber ${i + 1}: snapshot gagal dibaca (${res.status})`);
  sebelum.push(await sidik(res));
}

console.log(`Menjalankan: ${PERINTAH}`);
execSync(PERINTAH, { stdio: "inherit" });

// Tunggu aplikasi menjawab lagi.
let siap = false;
for (let k = 0; k < 60 && !siap; k++) {
  await tunggu(2000);
  siap = await baca(urls[0]).then((r) => r.status < 500, () => false);
}
if (!siap) throw new Error("Aplikasi tidak menjawab setelah 2 menit");

console.log("| # | Baris | Waktu sync | Setelah dibuat ulang |");
console.log("|---|---|---|---|");
let gagal = 0;
for (const [i, url] of urls.entries()) {
  const res = await baca(url);
  const sesudah = res.ok ? await sidik(res) : null;
  const sama = sesudah?.hash === sebelum[i].hash && sesudah.syncedAt === sebelum[i].syncedAt;
  if (!sama) gagal++;
  console.log(`| ${i + 1} | ${sebelum[i].rows} | ${sebelum[i].syncedAt} | ${sama ? "tetap ada, sama" : `BERUBAH/HILANG (${res.status})`} |`);
}
process.exitCode = gagal ? 1 : 0;

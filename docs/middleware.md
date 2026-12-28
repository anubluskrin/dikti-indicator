# Middleware Snapshot: DuckDB + Parquet

Kode yang dibahas: branch `feat/snapshot-sync`.

## Rancangan

```
Spreadsheet ──sync──► data/snapshots/*.parquet ──DuckDB + API──► Browser
```

- Spreadsheet tetap sumber data. Neon hanya untuk akun, koneksi, dan target IKU.
- `POST /api/sync` mengunduh spreadsheet dan menulis Parquet. Jika gagal, snapshot lama dipertahankan.
- `GET /api/snapshot?url=...` membaca snapshot.
- Container `sync-cron` memanggil sync semua sumber setiap 6 jam.

## Cara menjalankan

Ambil kodenya:

```bash
git fetch
git checkout feat/snapshot-sync
git pull
```

1. Isi `DATABASE_URL` dan `SYNC_SECRET` di file `.env` (bukan hanya `.env.local`; file `.env.local` tetap harus ada walau kosong, karena `docker-compose.yml` membaca variabel `sync-cron` dari `.env`).
2. `docker compose up --build -d iku-app sync-cron`
3. Jika container gagal tersambung ke Neon (`ETIMEDOUT`), coba tambahkan di `.env`: `NODE_OPTIONS=--no-network-family-autoselection --dns-result-order=ipv4first`, lalu `docker compose up -d --force-recreate iku-app`.

## Skrip uji

Semua skrip membaca `experiments/sumber.txt` (satu URL per baris, tidak ikut di-commit). Jalankan dari folder proyek.

| Perintah | Fungsi | Butuh aplikasi jalan? |
|---|---|---|
| `node experiments/ukur.mjs` | Waktu sebelum dan sesudah | Ya |
| `node --no-warnings experiments/uji-data.mjs` | Jumlah tab, baris, kolom, dan uji tipe data di DuckDB | Tidak |
| `node experiments/uji-restart.mjs` | Data tetap ada setelah container dibuat ulang | Ya (Docker) |

Jadwal sync diperiksa dengan `docker compose up -d sync-cron`, tunggu 40 detik, lalu `docker compose logs sync-cron`. Hasil yang diharapkan berisi `total`, `success`, dan `failed`.

## Alasan memilih DuckDB + Parquet

- Berjalan di dalam aplikasi Next.js, tanpa server database tambahan.
- Tidak mengubah struktur database Neon.
- Parquet menyimpan tipe data per kolom dan siap dipakai untuk query agregasi.

## Hasil pengukuran

### Data dummy di Google Sheets

Diukur 25 Desember 2026 dengan `node experiments/ukur.mjs`, aplikasi dijalankan dengan Docker. Data **karangan**: satu spreadsheet, 6 tab, unduhan `.xlsx` 36 KB.

| Tab | Baris | Kolom | Sebelum (ms) | Sesudah (ms) | Respons snapshot | Data sama? |
|---|---|---|---|---|---|---|
| IKU 001 | 18 | 6 | 843 | 60 | 2 KB | ya |
| IKU 002 | 18 | 14 | 816 | 56 | 6 KB | ya |
| IKU 003 | 18 | 7 | 730 | 57 | 4 KB | ya |
| IKU 005 | 18 | 7 | 809 | 57 | 3 KB | ya |
| IKU 007 | 18 | 7 | 698 | 67 | 3 KB | ya |
| IKU 009 | 18 | 9 | 714 | 57 | 5 KB | ya |

Median: **770 ms menjadi 57 ms** (sekitar 13 kali lebih cepat). Target 50 ms belum tercapai (56–67 ms). Sync memakan 1,0–1,5 detik.

Hasil ini belum mewakili data IKU asli, terutama untuk data yang besar.

### Di browser (tab Network, tanpa throttling, Docker, IKU 009)

- Uji ulang: hanya 1 request `snapshot`.
- Tidak ada request `export`: browser tidak mengunduh dari Google saat halaman dimuat.
- Pada uji pertama muncul 2 request `snapshot` (9,9 kB, 152 ms dan 259 ms), saat itu tidak terulang pada uji ulang, tetapi muncul lagi saat pindah tab. Waktu ini di atas target 50 ms.

### Data buatan (10 kolom, server lokal hasil build, 2 CPU)

"Sebelum" di sini **tanpa waktu jaringan ke Google**, sehingga lebih cepat daripada kondisi nyata.

| Baris | Sebelum (ms) | Sesudah (ms) | Ukuran unduhan `.xlsx` | Ukuran respons snapshot |
|---|---|---|---|---|
| 1.000 | 20–60 | 24–33 | 362 KB | 158 KB |
| 10.000 | 270–280 | 65–67 | 3,5 MB | 1,6 MB |
| 50.000 | 1.400–1.800 | 270–290 | 18 MB | 7,8 MB |

Pada data buatan, respons di bawah 50 ms hanya tercapai pada 1.000 baris.

## Temuan

1. **Waktu sync terakhir belum tampil di dashboard** (tugas C langkah 4).
2. **Kolom campuran angka dan teks berubah.** Satu sel `-` membuat seluruh angka di kolom itu kembali sebagai teks.
3. **Nilai `TRUE`/`FALSE` berubah menjadi teks** `"true"`/`"false"` (diuji dengan file karangan lewat `uji-data.mjs`). Temuan nomor 2 juga terulang pada uji ini.
4. **`GET /api/snapshot` dan sync satu sumber tidak memeriksa login.** Siapa pun bisa memicu sync spreadsheet apa pun dan mengisi disk.
5. **Belum ada agregasi di server.** Semua baris masih dikirim ke browser.
6. **Pindah tab IKU meminta snapshot yang sama 2 kali.** Klik menu dan efek pergantian tab sama-sama memuat data.

## Belum diuji

- Data tetap ada setelah container di-restart, dan jadwal `sync-cron`.
- Pindah antar-tab IKU: yang diuji baru IKU 009.
- Data IKU asli (13 sumber).
- `uji-data.mjs` dan `uji-restart.mjs` baru diuji dengan data karangan, tanpa Google dan tanpa Docker.

## Rekomendasi untuk mentor

Untuk mendekati target 50 ms, coba pakai ulang satu instance DuckDB di `store.ts`. Saat ini instance baru dibuat di setiap request. Di lingkungan uji terpisah, memakai ulang menghemat sekitar 13 ms per request. Apakah itu cukup harus diukur lagi.

Pakai rancangan ini untuk mengurangi unduhan dari Google. Jika data bisa melebihi beberapa ribu baris dan target 50 ms wajib, langkah berikutnya adalah menghitung ringkasan IKU di server dengan DuckDB, sehingga browser tidak menerima semua baris.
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
git checkout docs/eksplorasi-olap
git pull
```

1. Isi `DATABASE_URL` dan `SYNC_SECRET` di file `.env` (bukan hanya `.env.local`; file `.env.local` tetap harus ada walau kosong, karena `docker-compose.yml` membaca variabel `sync-cron` dari `.env`).
2. `docker compose up --build -d iku-app sync-cron`
3. Jika container gagal tersambung ke Neon (`ETIMEDOUT`), coba tambahkan di `.env`: `NODE_OPTIONS=--no-network-family-autoselection --dns-result-order=ipv4first`, lalu `docker compose up -d --force-recreate iku-app sync-cron`.

## Skrip uji

Semua skrip membaca `experiments/sumber.txt` (satu URL per baris, tidak ikut di-commit). Jalankan dari folder proyek.

| Perintah | Fungsi | Butuh aplikasi jalan? |
|---|---|---|
| `node experiments/ukur.mjs` | Waktu sebelum dan sesudah | Ya |
| `node --no-warnings experiments/uji-data.mjs` | Jumlah tab, baris, kolom, dan uji tipe data di DuckDB | Tidak |
| `node experiments/uji-restart.mjs` | Data tetap ada setelah container dibuat ulang | Ya (Docker) |

Untuk Node di bawah 22.18, `uji-data.mjs` perlu opsi tambahan: `node --experimental-strip-types --no-warnings experiments/uji-data.mjs`.

Jadwal sync diperiksa dengan `docker compose up -d sync-cron`, tunggu 40 detik, lalu `docker compose logs sync-cron`. Hasil yang diharapkan berisi `total`, `success`, dan `failed`.

## Alasan memilih DuckDB + Parquet

- Berjalan di dalam aplikasi Next.js, tanpa server database tambahan.
- Tidak mengubah struktur database Neon.
- Parquet menyimpan tipe data per kolom dan siap dipakai untuk query agregasi.

## Hasil pengukuran

### Data IKU 2026 di Google Sheets

Diukur 29 Desember 2026 dengan `node experiments/ukur.mjs`, aplikasi dijalankan dengan Docker. Enam spreadsheet "IKU 2026" (belum dikonfirmasi sebagai data asli). Yang diukur satu tab per spreadsheet.

| Sumber | Baris | Kolom | Unduhan | Sebelum (ms) | Sync (ms) | Sesudah (ms) | Respons snapshot | Data sama? |
|---|---|---|---|---|---|---|---|---|
| 1 | 63 | 9 | 8 KB | 682 | 972 | 61 | 12 KB | ya |
| 2 | 63 | 13 | 10 KB | 708 | 965 | 57 | 17 KB | ya |
| 3 | 63 | 6 | 8 KB | 598 | 748 | 55 | 9 KB | ya |
| 4 | 31 | 6 | 31 KB | 672 | 900 | 50 | 4 KB | ya |
| 5 | 63 | 16 | 10 KB | 674 | 726 | 55 | 20 KB | ya |
| 6 | 18 | 20 | 70 KB | 801 | 1424 | 58 | 9 KB | ya |

Median: **678 ms menjadi 56 ms** (sekitar 12 kali lebih cepat). Target 50 ms belum konsisten tercapai (50–61 ms).

Data masih kecil, sehingga hasil ini belum mewakili data yang besar.

### Di browser (tab Network, tanpa throttling, Docker, data dummy)

Diukur 28 Desember 2026 saat berpindah antar-tab IKU. Filter `export` kosong: browser tidak mengunduh dari Google.

| Tab | Jumlah request | Waktu (ms) | Median (ms) | Ukuran |
|---|---|---|---|---|
| IKU 001 | 2 | 95, 54 | 75 | 2,8 kB |
| IKU 002 | 4 | 68, 99, 90, 56 | 79 | 6,0 kB |
| IKU 003 | 3 | 86, 92, 84 | 86 | 4,0 kB |
| IKU 005 | 2 | 145, 255 | 200 | 3,4 kB |
| IKU 007 | 2 | 106, 69 | 88 | 3,3 kB |
| IKU 009 | 2 | 97, 73 | 85 | 5,3 kB |

Median dari 15 request: **90 ms** (54–255 ms). Tidak ada request di bawah 50 ms.

### Data tetap ada dan jadwal sync

- `uji-restart.mjs`: setelah container `iku-app` dibuat ulang, 6 snapshot tetap ada dan isinya sama.
- Log `sync-cron`: ada sync semua sumber yang berhasil (13 dari 13, lalu 19 dari 19) dan satu kegagalan HTTP 500. 
- Pengecekan 29 Desember dengan data IKU 2026: `uji-restart.mjs` 6 dari 6 tetap ada dan sama, `uji-data.mjs` 8 tab datanya sama, dan `sync-cron` 19 dari 19 berhasil. Pada pengecekan ini HTTP 500 disebabkan `ETIMEDOUT` saat menyambung ke Neon, dan teratasi setelah `NODE_OPTIONS` ditambahkan.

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
6. **Pindah tab IKU meminta snapshot yang sama 2 kali atau lebih** (terlihat di semua tab). Klik menu dan efek pergantian tab sama-sama memuat data.
7. **Form tambah dan ubah koneksi masih mengunduh langsung dari Google** (`fetchSpreadsheetSheets`, untuk mengisi daftar tab). Melihat dashboard tidak terdampak. Temuan ini dari membaca kode.
8. **Data hanya diperbarui oleh `sync-cron` (tiap 6 jam) atau saat koneksi ditambahkan.** Tanpa `sync-cron`, snapshot yang sudah ada tidak berubah.
9. **Tab IKU 002 punya kolom tanpa judul** (terbaca sebagai `__EMPTY`). Pada data IKU 2026, tab "Hasil Survey Lulusan" (IKU 001) juga punya 3 kolom tanpa judul: 2 kolom kosong dan 1 kolom catatan rumus.
10. **Jika sync terjadwal gagal, percobaan berikutnya baru 6 jam kemudian.** Temuan ini dari membaca `docker-compose.yml`.

## Belum diuji

- Data IKU asli. Data IKU 2026 yang dipakai belum dikonfirmasi sebagai data asli.
- Waktu di tab Network dengan data IKU 2026.
- Waktu **sebelum** perubahan di tab Network (yang ada baru dari skrip).
- Apakah `sync-cron` benar berulang setiap 6 jam.

## Rekomendasi untuk mentor

Untuk mendekati target 50 ms, coba pakai ulang satu instance DuckDB di `store.ts`. Saat ini instance baru dibuat di setiap request. Di lingkungan uji terpisah, memakai ulang menghemat sekitar 13 ms per request. Apakah itu cukup harus diukur lagi.

Pakai rancangan ini untuk mengurangi unduhan dari Google. Jika data bisa melebihi beberapa ribu baris dan target 50 ms wajib, langkah berikutnya adalah menghitung ringkasan IKU di server dengan DuckDB, sehingga browser tidak menerima semua baris.
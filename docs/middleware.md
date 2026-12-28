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

Diukur 28 Desember 2026 dengan `node experiments/ukur.mjs`, aplikasi dijalankan dengan Docker. Data **karangan**: satu spreadsheet, 6 tab, unduhan `.xlsx` 36 KB.

| Tab | Baris | Kolom | Sebelum (ms) | Sync (ms) | Sesudah (ms) | Respons snapshot | Data sama? |
|---|---|---|---|---|---|---|---|
| IKU 001 | 18 | 6 | 736 | 1719 | 74 | 2 KB | ya |
| IKU 002 | 18 | 14 | 710 | 1077 | 60 | 6 KB | ya |
| IKU 003 | 18 | 7 | 735 | 1044 | 71 | 4 KB | ya |
| IKU 005 | 18 | 7 | 738 | 1028 | 56 | 3 KB | ya |
| IKU 007 | 18 | 7 | 695 | 827 | 52 | 3 KB | ya |
| IKU 009 | 18 | 9 | 740 | 827 | 60 | 5 KB | ya |

Median: **736 ms menjadi 60 ms** (sekitar 12 kali lebih cepat). Target 50 ms belum tercapai (52–74 ms).

Hasil ini belum mewakili data IKU asli, terutama untuk data yang besar.

### Di browser (tab Network, tanpa throttling, Docker)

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
- Log `sync-cron`: ada sync semua sumber yang berhasil (13 dari 13, lalu 19 dari 19) dan satu kegagalan HTTP 500. Penyebab kegagalan belum diperiksa.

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
9. **Tab IKU 002 punya kolom tanpa judul** (terbaca sebagai `__EMPTY`).
10. **Jika sync terjadwal gagal, percobaan berikutnya baru 6 jam kemudian.** Temuan ini dari membaca `docker-compose.yml`.

## Belum diuji

- Data IKU asli. Semua spreadsheet yang tersedia saat ini data dummy (asal pembuatannya tidak diketahui), sehingga hasil di atas belum mewakili ukuran dan isi data sebenarnya.
- Waktu **sebelum** perubahan di tab Network (yang ada baru dari skrip).
- Apakah `sync-cron` benar berulang setiap 6 jam.

## Rekomendasi untuk mentor

Untuk mendekati target 50 ms, coba pakai ulang satu instance DuckDB di `store.ts`. Saat ini instance baru dibuat di setiap request. Di lingkungan uji terpisah, memakai ulang menghemat sekitar 13 ms per request. Apakah itu cukup harus diukur lagi.

Pakai rancangan ini untuk mengurangi unduhan dari Google. Jika data bisa melebihi beberapa ribu baris dan target 50 ms wajib, langkah berikutnya adalah menghitung ringkasan IKU di server dengan DuckDB, sehingga browser tidak menerima semua baris.
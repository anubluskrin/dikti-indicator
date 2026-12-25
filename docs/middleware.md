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

1. Isi `SYNC_SECRET` di file `.env` (bukan hanya `.env.local`, karena `docker-compose.yml` membaca variabel `sync-cron` dari `.env`).
2. `docker compose up --build`
3. Jika container gagal tersambung ke Neon (`ETIMEDOUT`), coba tambahkan di `.env`: `NODE_OPTIONS=--no-network-family-autoselection --dns-result-order=ipv4first`, lalu `docker compose up -d --force-recreate iku-app`.

## Alasan memilih DuckDB + Parquet

- Berjalan di dalam aplikasi Next.js, tanpa server database tambahan.
- Tidak mengubah struktur database Neon.
- Parquet menyimpan tipe data per kolom dan siap dipakai untuk query agregasi.

## Hasil pengukuran

### Data IKU asli

Cara mengukur: jalankan aplikasi, isi `experiments/sumber.txt`, lalu `node experiments/ukur.mjs`.

Diukur 25 Desember 2026 pada 6 link, di laptop anggota tim.

| Link | IKU | Tab | Baris | Kolom | Sebelum (ms) | Sesudah (ms) | Unduhan `.xlsx` | Respons snapshot | Data sama? |
|---|---|---|---|---|---|---|---|---|---|
| 1 | (isi) | 2 | 18 | 20 | 1095 | 86 | 130 KB | 9 KB | ya |
| 2 | (isi) | 1 | 63 | 6 | 742 | 68 | 8 KB | 9 KB | ya |
| 3 | (isi) | 2 | 63 | 9 | 1208 | 86 | 8 KB | 12 KB | ya |
| 4 | (isi) | 1 | 63 | 13 | 835 | 73 | 10 KB | 17 KB | ya |
| 5 | (isi) | 1 | 63 | 16 | 1287 | 75 | 10 KB | 20 KB | ya |
| 6 | (isi) | 2 | 18 | 20 | 1036 | 59 | 70 KB | 9 KB | ya |

Median: **1.066 ms menjadi 74 ms** (sekitar 14 kali lebih cepat). Target 50 ms belum tercapai (59–86 ms). Sync memakan 0,9–2,5 detik, tetapi tidak dialami saat snapshot sudah ada.

### Di browser (tab Network, tanpa throttling, Docker, IKU 009)

- Ada 2 request `snapshot`, status 200, masing-masing 9,9 kB, selama 152 ms dan 259 ms.
- Filter `export` kosong: browser tidak mengunduh dari Google saat halaman dimuat.
- Waktu di browser lebih lambat daripada hasil skrip, dan di atas target 50 ms.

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
3. **`GET /api/snapshot` dan sync satu sumber tidak memeriksa login.** Siapa pun bisa memicu sync spreadsheet apa pun dan mengisi disk.
4. **Belum ada agregasi di server.** Semua baris masih dikirim ke browser.
5. **Snapshot yang sama tampaknya diminta dua kali** saat halaman IKU 009 dimuat.

## Belum diuji

- Data tetap ada setelah container di-restart, dan jadwal `sync-cron`.
- Pindah antar-tab IKU: yang diuji baru IKU 009.

## Rekomendasi untuk mentor

Untuk mendekati target 50 ms, coba pakai ulang satu instance DuckDB di `store.ts`. Saat ini instance baru dibuat di setiap request. Di lingkungan uji terpisah, memakai ulang menghemat sekitar 13 ms per request. Apakah itu cukup harus diukur lagi.

Pakai rancangan ini untuk mengurangi unduhan dari Google. Jika data bisa melebihi beberapa ribu baris dan target 50 ms wajib, langkah berikutnya adalah menghitung ringkasan IKU di server dengan DuckDB, sehingga browser tidak menerima semua baris.

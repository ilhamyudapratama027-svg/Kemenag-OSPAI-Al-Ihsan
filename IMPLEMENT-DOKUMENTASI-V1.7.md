# Dokumentasi Acara V1.7 — Patch tampilan dan integrasi

Patch ini dibuat berdasarkan file source yang disediakan untuk website Kemenag OSPAI.
Migration `006_event_documentation.sql` dan bucket privat diasumsikan sudah berhasil diterapkan serta diperiksa.

## File pada patch

- `dokumentasi.html` — mengganti placeholder menjadi galeri album.
- `assets/css/dokumentasi.css` — gaya khusus modul Dokumentasi.
- `assets/js/dokumentasi.js` — UI, album, preview dan proses upload.
- `assets/js/supabase-client.js` — menambahkan fungsi backend Dokumentasi tanpa mengganti fungsi Notulensi/Uang Kas.

## Cara menerapkan ke repository lokal

1. Pastikan berada di branch `feature/dokumentasi-v1.7`.
2. Salin `dokumentasi.html` ke root repository.
3. Salin `dokumentasi.css` ke `assets/css/dokumentasi.css`.
4. Salin `dokumentasi.js` ke `assets/js/dokumentasi.js`.
5. Ganti `assets/js/supabase-client.js` dengan file patch.
6. Jangan mengganti `assets/js/supabase-config.js`.
7. Jangan jalankan ulang migration 006.

## Pemeriksaan awal

Jalankan dari PowerShell pada root repository:

```powershell
node --check assets/js/supabase-client.js
node --check assets/js/dokumentasi.js
git diff --check
git status -sb
```

## Pengujian lokal

Jalankan server lokal yang sudah digunakan proyek:

```powershell
node .\local-server.cjs
```

Buka `http://127.0.0.1:5500/dokumentasi.html`, login, buat satu album uji, unggah satu foto kecil terlebih dahulu, lalu unggah satu file video kecil. Pastikan preview hanya dapat diminta melalui sesi login dan signed URL.

## Catatan keamanan dan operasional

- Bucket `event-documentation` tetap privat.
- Foto maksimal 15.000.000 byte; video maksimal 48.000.000 byte.
- File sampai 6 MiB memakai upload standar; file yang lebih besar memakai TUS Resumable Upload ke hostname Storage langsung (`<project-ref>.storage.supabase.co`) dengan publishable key dan access token sesi.
- URL media bertanda tangan berlaku 300 detik. Tautan tersebut dapat dipakai oleh siapa pun yang memilikinya selama masih berlaku; jangan bagikan ke publik.
- Pengelolaan album/media mengikuti RLS migration 006 (admin/editor). Anggota treasurer hanya dapat membaca.
- Penghapusan album menjalankan urutan Storage → metadata media → album agar FK `ON DELETE RESTRICT` dipatuhi.
- Jangan mengunggah service role key atau rahasia Supabase ke source code.
- Notulensi dan Uang Kas tidak diubah oleh patch ini.

## Batas verifikasi

Pemeriksaan statis JavaScript dan HTML tidak dapat membuktikan izin Supabase atau pengiriman TUS pada proyek produksi. Uji upload dan kebijakan RLS harus dilakukan menggunakan sesi anggota di lingkungan lokal sebelum commit/PR.

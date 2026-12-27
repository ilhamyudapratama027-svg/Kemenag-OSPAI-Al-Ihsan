# Uang Kas Divisi V1.6 — Panduan Rilis

Modul Uang Kas V1.6 sudah tersedia pada branch `main` dan ditinjau melalui pengujian lokal serta Supabase.

## Fitur
- Pencatatan pemasukan dan pengeluaran.
- Kategori transaksi, tanggal, nominal Rupiah, pihak terkait, dan keterangan.
- Satu bukti transaksi per catatan: PDF, JPG/JPEG, PNG, WEBP, maksimal 20 MiB.
- Bukti disimpan pada bucket privat \`cash-transaction-receipts\` dan dibuka lewat signed URL 5 menit.
- Ringkasan pemasukan, pengeluaran, serta saldo bersih berdasarkan rentang tanggal.
- Pencarian dan filter tanggal, jenis, status.
- Ekspor transaksi terfilter ke CSV.
- Riwayat audit otomatis untuk insert, update, dan pembatalan.
- Operasional saat ini memakai satu akun Administrator bersama untuk seluruh anggota. Semua pemegang kredensial memiliki kewenangan Administrator yang sama; audit mencatat UUID akun yang sama sehingga tidak dapat membedakan individu pelaku.
- Transaksi tidak dapat dihapus permanen. Pembatalan oleh pengurus wajib disertai alasan minimal 8 karakter. Status voided dikecualikan dari saldo dan tetap tersimpan dalam audit.
- Keanggotaan akses direpresentasikan oleh baris profil yang masih terdaftar di `public.profiles`. Menonaktifkan profil membuat pengguna kehilangan akses aplikasi setelah sesi diperbarui.

## Model akses yang digunakan saat ini

Seluruh anggota memakai satu akun Administrator bersama sesuai keputusan pengelola. Dengan model ini:
- Tidak perlu membuat akun Bendahara atau akun Auth tambahan.
- Migration 004 sudah memberi akses penuh kepada role `admin`; migration 005 tidak perlu dijalankan untuk pola ini.
- Semua pemegang username/password bersama memiliki hak Administrator, termasuk membaca, menambah, mengedit, dan membatalkan transaksi dengan alasan.
- Audit tetap aktif, tetapi seluruh aktivitas memakai UUID akun Administrator yang sama sehingga identitas individu pelaku tidak dapat dibedakan.
- Jangan menyimpan username/password di source code, README, atau GitHub.

Migration 005 tetap tersedia sebagai opsi masa depan apabila organisasi kelak menggunakan akun Auth terpisah untuk role `editor` atau `treasurer` dan ingin memberikan kewenangan kas setara. Jangan jalankan migration 005 pada konfigurasi satu akun Administrator bersama saat ini.

## File perubahan
- \`uang-kas.html\`
- \`assets/css/uang-kas.css\`
- \`assets/js/uang-kas.js\`
- \`assets/js/supabase-client.js\` (ditambah operasi Uang Kas; operasi Notulensi tetap dipertahankan)
- \`supabase/migrations/004_cash_management.sql\`
- \`supabase/diagnostics/check_cash_management.sql\`
- \`README.md\`

## Status database dan penyiapan proyek baru

**Proyek Supabase produksi saat ini:** migration `004_cash_management.sql` sudah dijalankan dan struktur tabel, RLS, bucket privat, policy, serta trigger sudah diperiksa. Jangan jalankan ulang migration 004 pada proyek ini.

Untuk proyek Supabase baru:
1. Pastikan migration `001`, `002`, dan `003` sudah sukses.
2. Jalankan `supabase/migrations/004_cash_management.sql` satu kali.
3. Jalankan `supabase/diagnostics/check_cash_management.sql`.
4. Pastikan tabel transaksi dan audit tersedia, RLS aktif, bucket privat, batas file 20,971,520 bytes, serta policy dan trigger sesuai hasil diagnostik.
5. Migration 005 tidak diperlukan untuk satu akun Administrator bersama. Jalankan hanya jika pengelola kelak memilih akun Auth terpisah untuk role lain dan sudah meninjau dampak hak aksesnya.

## Uji fungsional
1. Login sebagai Admin, buat transaksi pemasukan tanpa lampiran.
2. Buat transaksi pengeluaran dengan bukti PDF/gambar yang kecil dan valid.
3. Periksa ringkasan saldo dan nilai CSV.
4. Buka bukti transaksi dari daftar.
5. Edit transaksi; pastikan riwayat audit bertambah.
6. Batalkan satu transaksi sebagai salah satu pengurus dengan alasan minimal 8 karakter; saldo harus mengecualikannya dan transaksi tetap tampil saat filter Dibatalkan.
7. Dengan model satu akun bersama, pastikan akun Administrator dapat membaca, menambah, mengedit, serta membatalkan transaksi dengan alasan. Periksa bahwa audit mencatat UUID akun yang sama.
8. Pastikan transaksi tidak memiliki tombol hapus dan bukti terpasang tidak dapat diganti.

## Keamanan dan catatan
- Database RLS adalah batas keamanan utama; pembatasan tombol pada browser hanya UX.
- Tidak ada grant DELETE untuk tabel transaksi.
- Receipt bucket privat. Tidak ada policy UPDATE. Policy DELETE Storage hanya mengizinkan orphan (file belum tertaut ke transaksi) agar upload yang gagal tersimpan bisa dibersihkan.
- Bukti transaksi yang sudah terpasang diperlakukan immutable.
- Migration tidak membuat data transaksi contoh.
- Jalankan pemeriksaan dan pengujian sebelum branch digabungkan ke \`main\`.

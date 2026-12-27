# Uang Kas Divisi V1.6 — Tahap Pengembangan

Implementasi dikembangkan pada branch \`feature/uang-kas-v1.6\`, tidak langsung ke \`main\`.

## Fitur
- Pencatatan pemasukan dan pengeluaran.
- Kategori transaksi, tanggal, nominal Rupiah, pihak terkait, dan keterangan.
- Satu bukti transaksi per catatan: PDF, JPG/JPEG, PNG, WEBP, maksimal 20 MiB.
- Bukti disimpan pada bucket privat \`cash-transaction-receipts\` dan dibuka lewat signed URL 5 menit.
- Ringkasan pemasukan, pengeluaran, serta saldo bersih berdasarkan rentang tanggal.
- Pencarian dan filter tanggal, jenis, status.
- Ekspor transaksi terfilter ke CSV.
- Riwayat audit otomatis untuk insert, update, dan pembatalan.
- Operasional saat ini memakai satu akun Administrator bersama untuk seluruh anggota. Semua pemegang kredensial memiliki kewenangan Administrator; audit akan menampilkan UUID akun yang sama untuk setiap anggota dan tidak dapat mengidentifikasi individu pelaku.
- Transaksi tidak dapat dihapus permanen. Pembatalan oleh pengurus wajib disertai alasan minimal 8 karakter. Status voided dikecualikan dari saldo dan tetap tersimpan dalam audit.
- Keanggotaan akses direpresentasikan oleh baris profil yang masih terdaftar di `public.profiles`. Menonaktifkan profil membuat pengguna kehilangan akses aplikasi setelah sesi diperbarui.

## Model akses yang dipakai saat ini

Seluruh anggota menggunakan satu akun Administrator bersama sesuai keputusan pengelola. Dengan model ini:
- Tidak perlu membuat akun Bendahara atau akun Auth tambahan.
- Tidak perlu menjalankan migration `005_cash_pengurus_access.sql`; migration 004 sudah memberi akses penuh kepada role `admin`.
- Semua pemegang username/password bersama mempunyai hak Administrator yang sama, termasuk melihat, menambah, mengedit, dan membatalkan transaksi dengan alasan.
- Audit tetap mencatat aktivitas, tetapi semua tindakan menggunakan UUID akun Administrator yang sama. Sistem tidak dapat membedakan anggota yang melakukan tindakan.
- Jangan menaruh username/password di source code, README, atau GitHub.

Migration 005 tetap tersedia sebagai opsi untuk perubahan model akses di masa depan, apabila organisasi kelak membuat akun Auth terpisah bagi role `editor` dan `treasurer` lalu secara sadar memberikan kewenangan kas setara. Jangan jalankan migration 005 untuk model satu akun Administrator bersama yang digunakan sekarang.

## File perubahan
- \`uang-kas.html\`
- \`assets/css/uang-kas.css\`
- \`assets/js/uang-kas.js\`
- \`assets/js/supabase-client.js\` (ditambah operasi Uang Kas; operasi Notulensi tetap dipertahankan)
- \`supabase/migrations/004_cash_management.sql\`
- \`supabase/diagnostics/check_cash_management.sql\`
- \`README.md\`

## Penerapan database (setelah patch ditinjau dan disetujui)
1. Pastikan migration \`001\`, \`002\`, dan \`003\` sudah sukses.
2. Pada Supabase Dashboard → SQL Editor, jalankan \`supabase/migrations/004_cash_management.sql\` satu kali.
3. Jalankan \`supabase/diagnostics/check_cash_management.sql\`.
4. Nilai yang diharapkan: tabel transaksi dan audit tersedia, kedua RLS aktif, bucket privat, batas file 20,971,520 bytes, tiga policy tabel kas, satu policy audit, tiga policy Storage.
5. Uji dengan data transaksi percobaan sebelum memasukkan catatan keuangan sesungguhnya.

## Uji fungsional
1. Login sebagai Admin, buat transaksi pemasukan tanpa lampiran.
2. Buat transaksi pengeluaran dengan bukti PDF/gambar yang kecil dan valid.
3. Periksa ringkasan saldo dan nilai CSV.
4. Buka bukti transaksi dari daftar.
5. Edit transaksi; pastikan riwayat audit bertambah.
6. Batalkan satu transaksi sebagai salah satu pengurus dengan alasan minimal 8 karakter; saldo harus mengecualikannya dan transaksi tetap tampil saat filter Dibatalkan.
7. Untuk model satu akun bersama saat ini, pastikan akun Administrator dapat membaca, menambah, mengedit, serta membatalkan transaksi dengan alasan. Audit akan memakai UUID akun yang sama.
8. Pastikan transaksi tidak memiliki tombol hapus dan bukti terpasang tidak dapat diganti.

## Keamanan dan catatan
- Database RLS adalah batas keamanan utama; pembatasan tombol pada browser hanya UX.
- Tidak ada grant DELETE untuk tabel transaksi.
- Receipt bucket privat. Tidak ada policy UPDATE. Policy DELETE Storage hanya mengizinkan orphan (file belum tertaut ke transaksi) agar upload yang gagal tersimpan bisa dibersihkan.
- Bukti transaksi yang sudah terpasang diperlakukan immutable.
- Migration tidak membuat data transaksi contoh.
- Jalankan pemeriksaan dan pengujian sebelum branch digabungkan ke \`main\`.

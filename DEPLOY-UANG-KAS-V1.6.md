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
- Semua profil pengurus aktif (`admin`, `editor`, `treasurer`) memiliki kewenangan kas yang setara: melihat, menambah, mengedit, dan membatalkan dengan alasan. Setiap orang tetap menggunakan akun pribadi, bukan kata sandi bersama.
- Transaksi tidak dapat dihapus permanen. Pembatalan oleh pengurus wajib disertai alasan minimal 8 karakter. Status voided dikecualikan dari saldo dan tetap tersimpan dalam audit.
- Keanggotaan akses direpresentasikan oleh baris profil yang masih terdaftar di `public.profiles`. Menonaktifkan profil membuat pengguna kehilangan akses aplikasi setelah sesi diperbarui.

## Kebijakan satu tingkat akses pengurus

Migration 004 awalnya membatasi akses kas pada Admin dan Bendahara. Karena semua pengurus aktif perlu memperoleh akses setara, jalankan migration tambahan `supabase/migrations/005_cash_pengurus_access.sql` setelah 004. Migration 005 mengubah policy kas, audit, dan Storage agar berlaku untuk ketiga role profil yang sudah ada (`admin`, `editor`, `treasurer`). Tidak perlu mengubah constraint role pada migration 001.

Setiap pengurus tetap memakai akun Auth pribadi. Jangan membagikan satu username/password bersama karena identitas pelaku transaksi dan audit akan hilang. Profil di `public.profiles` menjadi daftar akun yang berhak masuk. Pengurus yang tidak lagi aktif harus dinonaktifkan dengan menghapus/menonaktifkan profilnya melalui administrator database, bukan menghapus catatan transaksi.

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
7. Login menggunakan akun pribadi pengurus lain (role `editor` atau `treasurer`). Pastikan dapat membaca, menambah, mengedit, dan membatalkan transaksi. Pastikan audit mencatat UUID akun yang benar.
9. Pastikan transaksi tidak memiliki tombol hapus dan bukti terpasang tidak dapat diganti.

## Keamanan dan catatan
- Database RLS adalah batas keamanan utama; pembatasan tombol pada browser hanya UX.
- Tidak ada grant DELETE untuk tabel transaksi.
- Receipt bucket privat. Tidak ada policy UPDATE. Policy DELETE Storage hanya mengizinkan orphan (file belum tertaut ke transaksi) agar upload yang gagal tersimpan bisa dibersihkan.
- Bukti transaksi yang sudah terpasang diperlakukan immutable.
- Migration tidak membuat data transaksi contoh.
- Jalankan pemeriksaan dan pengujian sebelum branch digabungkan ke \`main\`.

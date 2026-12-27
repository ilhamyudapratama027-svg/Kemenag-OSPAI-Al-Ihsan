# Pemulihan Password Kemenag OSPAI

Alur ini memulihkan password akun Supabase Auth yang sudah ada. Alur ini tidak membuat akun, mengubah UUID, mengubah role pada `public.profiles`, atau membuka pendaftaran publik.

## Cara kerja

1. Pengguna membuka `reset-password.html` dari halaman login.
2. Pengguna memasukkan email akun Supabase Auth.
3. Aplikasi memanggil `auth.resetPasswordForEmail(email, { redirectTo })`.
4. Pesan hasil dibuat umum untuk mencegah pengungkapan apakah email terdaftar.
5. Tautan email mengarahkan kembali ke `reset-password.html`.
6. Supabase memverifikasi PKCE dan mengirim event `PASSWORD_RECOVERY`.
7. Hanya setelah event itu diterima, formulir password baru ditampilkan.
8. Aplikasi memanggil `auth.updateUser({ password })`. UUID dan role profil tetap sama.

Password pada formulir website harus minimal 12 karakter. Supabase Auth tetap memvalidasi dan menyimpan password.

## Konfigurasi wajib Supabase

Buka **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**. Tambahkan dua URL berikut:

```text
http://127.0.0.1:5500/reset-password.html
https://kemenagospai.github.io/Kemenag-OSPAI-Al-Ihsan/reset-password.html
```

Jika alamat/port localhost berbeda, tambahkan alamat yang benar-benar digunakan. Jangan mengubah Site URL produksi hanya untuk menguji localhost.

Pastikan:
- Email provider aktif pada Authentication → Providers.
- Template Reset Password mempertahankan parameter `redirect_to` yang dikirim aplikasi.
- Email dapat dikirim; untuk penggunaan produksi, konfigurasi SMTP organisasi/custom SMTP direkomendasikan.
- Pengguna membuka tautan dengan browser dan origin yang sama dengan saat permintaan reset dibuat, karena verifier PKCE tersimpan di browser tersebut.

## Pengujian lokal

1. Jalankan server dari root repository: `node .\\local-server.cjs`.
2. Buka `http://127.0.0.1:5500/index.html`.
3. Klik **Lupa password?**.
4. Masukkan email akun uji Bendahara.
5. Buka email dan ikuti tautan pada browser yang sama.
6. Pastikan formulir password baru tampil setelah sesi recovery tervalidasi.
7. Buat password baru minimal 12 karakter dan konfirmasi.
8. Pastikan pesan sukses muncul.
9. Login dengan password baru.
10. Pastikan profil dan role tetap `treasurer`.

## Keamanan

- Password, service role key, secret key, dan database password tidak ditambahkan ke frontend.
- Permintaan reset memakai respons umum untuk mencegah account enumeration.
- Pembaruan password memerlukan sesi Auth yang valid dan event pemulihan pada halaman.
- Jika tautan kedaluwarsa atau dibuka di browser lain, minta tautan reset baru dari browser yang akan digunakan.
- Reset password tidak mengubah `public.profiles`; role Bendahara tetap `treasurer`.

## Berkas yang terlibat

- `index.html` — tautan Lupa password.
- `reset-password.html` — formulir permintaan dan perubahan password.
- `assets/js/auth-recovery.js` — validasi sesi recovery.
- `assets/js/supabase-client.js` — helper Supabase Auth.

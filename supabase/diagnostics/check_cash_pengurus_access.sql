-- PEMERIKSAAN BACA-SAJA: kewenangan pengurus Uang Kas V1.6.1.
select
  schemaname,
  tablename,
  policyname,
  cmd,
  roles
from pg_policies
where
  (schemaname = 'public' and tablename in ('cash_transactions', 'cash_transaction_audit'))
  or
  (schemaname = 'storage' and tablename = 'objects' and policyname ilike '%pengurus%')
order by schemaname, tablename, policyname;

-- Profil terdaftar dan role (jalankan dengan akun yang memiliki izin melihat profil).
select role, count(*) as profile_count
from public.profiles
group by role
order by role;

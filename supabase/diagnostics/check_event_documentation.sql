-- Kemenag OSPAI V1.7 — pemeriksaan baca-saja Dokumentasi Acara.
-- Jalankan SETELAH 006_event_documentation.sql berhasil.
-- Satu result set agar mudah diperiksa dari Supabase SQL Editor.
-- Query ini hanya membaca katalog PostgreSQL dan konfigurasi Storage.

with checks as (
  select '01_album_table'::text as check_name,
    (to_regclass('public.event_documentation_albums') is not null) as passed,
    coalesce(to_regclass('public.event_documentation_albums')::text, 'Tabel tidak ditemukan') as details
  union all
  select '02_media_table',
    (to_regclass('public.event_documentation_media') is not null),
    coalesce(to_regclass('public.event_documentation_media')::text, 'Tabel tidak ditemukan')
  union all
  select '03_album_rls_enabled',
    coalesce((select c.relrowsecurity from pg_class c
      where c.oid = to_regclass('public.event_documentation_albums')), false),
    'RLS pada event_documentation_albums'
  union all
  select '04_media_rls_enabled',
    coalesce((select c.relrowsecurity from pg_class c
      where c.oid = to_regclass('public.event_documentation_media')), false),
    'RLS pada event_documentation_media'
  union all
  select '05_album_read_policy',
    exists (select 1 from pg_policies where schemaname='public'
      and tablename='event_documentation_albums'
      and policyname='event_documentation_albums_read_members' and cmd='SELECT'),
    'Anggota terdaftar dapat membaca album'
  union all
  select '06_album_insert_policy',
    exists (select 1 from pg_policies where schemaname='public'
      and tablename='event_documentation_albums'
      and policyname='event_documentation_albums_create_managers' and cmd='INSERT'),
    'Admin/Editor dapat membuat album'
  union all
  select '07_album_update_policy',
    exists (select 1 from pg_policies where schemaname='public'
      and tablename='event_documentation_albums'
      and policyname='event_documentation_albums_update_managers' and cmd='UPDATE'),
    'Admin/Editor dapat mengubah album'
  union all
  select '08_album_delete_policy',
    exists (select 1 from pg_policies where schemaname='public'
      and tablename='event_documentation_albums'
      and policyname='event_documentation_albums_delete_managers' and cmd='DELETE'),
    'Admin/Editor dapat menghapus album setelah media ditangani'
  union all
  select '09_media_read_policy',
    exists (select 1 from pg_policies where schemaname='public'
      and tablename='event_documentation_media'
      and policyname='event_documentation_media_read_members' and cmd='SELECT'),
    'Anggota terdaftar dapat membaca metadata media'
  union all
  select '10_media_insert_policy',
    exists (select 1 from pg_policies where schemaname='public'
      and tablename='event_documentation_media'
      and policyname='event_documentation_media_create_managers' and cmd='INSERT'),
    'Admin/Editor dapat mendaftarkan metadata media'
  union all
  select '11_media_update_policy',
    exists (select 1 from pg_policies where schemaname='public'
      and tablename='event_documentation_media'
      and policyname='event_documentation_media_update_managers' and cmd='UPDATE'),
    'Admin/Editor dapat mengubah caption, cover, dan urutan'
  union all
  select '12_media_delete_policy',
    exists (select 1 from pg_policies where schemaname='public'
      and tablename='event_documentation_media'
      and policyname='event_documentation_media_delete_managers' and cmd='DELETE'),
    'Admin/Editor dapat menghapus metadata media'
  union all
  select '13_private_bucket',
    exists (select 1 from storage.buckets where id='event-documentation'
      and name='event-documentation' and public=false),
    coalesce((select 'public=' || public::text || ', file_size_limit=' ||
      coalesce(file_size_limit::text,'NULL') from storage.buckets
      where id='event-documentation'),'Bucket tidak ditemukan')
  union all
  select '14_bucket_size_limit',
    exists (select 1 from storage.buckets where id='event-documentation'
      and file_size_limit=48000000),
    'Batas bucket yang diharapkan: 48.000.000 byte'
  union all
  select '15_bucket_mime_allowlist',
    exists (select 1 from storage.buckets where id='event-documentation'
      and allowed_mime_types @> array['image/jpeg','image/png','image/webp',
        'video/mp4','video/webm','video/quicktime']::text[]),
    'JPEG, PNG, WEBP, MP4, WEBM, QuickTime/MOV'
  union all
  select '16_storage_read_policy',
    exists (select 1 from pg_policies where schemaname='storage'
      and tablename='objects' and policyname='event_documentation_storage_read_members'
      and cmd='SELECT'),
    'Storage read dibatasi untuk anggota dan media terdaftar'
  union all
  select '17_storage_insert_policy',
    exists (select 1 from pg_policies where schemaname='storage'
      and tablename='objects' and policyname='event_documentation_storage_upload_managers'
      and cmd='INSERT'),
    'Storage upload dibatasi untuk Admin/Editor dan album aktif'
  union all
  select '18_storage_delete_policy',
    exists (select 1 from pg_policies where schemaname='storage'
      and tablename='objects' and policyname='event_documentation_storage_delete_managers'
      and cmd='DELETE'),
    'Storage delete dibatasi untuk Admin/Editor'
  union all
  select '19_album_guard_trigger',
    exists (select 1 from pg_trigger where tgrelid=to_regclass('public.event_documentation_albums')
      and tgname='event_documentation_albums_guard' and not tgisinternal),
    'Trigger melindungi identitas dan waktu pembuatan album'
  union all
  select '20_media_guard_trigger',
    exists (select 1 from pg_trigger where tgrelid=to_regclass('public.event_documentation_media')
      and tgname='event_documentation_media_guard' and not tgisinternal),
    'Trigger melindungi identitas dan lokasi file media'
  union all
  select '21_album_updated_at_column',
    exists (select 1 from information_schema.columns where table_schema='public'
      and table_name='event_documentation_albums' and column_name='updated_at'
      and data_type='timestamp with time zone'),
    'Kolom updated_at album tersedia'
  union all
  select '22_role_helper_available',
    to_regprocedure('private.has_any_role(text[])') is not null,
    'Helper role dari migration 001 tersedia'
),
policy_rows as (
  select
    'POLICY'::text as section,
    schemaname || '.' || tablename || '.' || policyname as item,
    cmd::text as result,
    'roles=' || array_to_string(roles, ',') || '; permissive=' || permissive as details
  from pg_policies
  where (schemaname='public'
    and tablename in ('event_documentation_albums','event_documentation_media'))
    or (schemaname='storage' and tablename='objects'
      and policyname like 'event_documentation_%')
),
summary_rows as (
  select
    'SUMMARY'::text as section,
    'album_count'::text as item,
    count(*)::text as result,
    'Jumlah album saat ini; 0 normal untuk instalasi baru'::text as details
  from public.event_documentation_albums
  union all
  select
    'SUMMARY',
    'media_count',
    count(*)::text,
    'Jumlah media saat ini; 0 normal untuk instalasi baru'
  from public.event_documentation_media
)
select
  'CHECK'::text as section,
  check_name as item,
  case when passed then 'PASS' else 'CHECK' end as result,
  details
from checks
union all
select section, item, result, details from policy_rows
union all
select section, item, result, details from summary_rows
order by section, item;

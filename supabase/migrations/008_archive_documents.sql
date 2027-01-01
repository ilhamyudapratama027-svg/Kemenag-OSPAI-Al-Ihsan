begin;

-- Migration 008: Arsip Organisasi Kemenag OSPAI.
-- Seluruh pengurus menggunakan satu akun bersama. Karena itu, operasi arsip
-- diberikan kepada role pengurus yang telah dikenal oleh private.has_any_role.
-- Dokumen publik dapat dibaca anon, sedangkan dokumen internal memerlukan login.

do $preflight$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'Tabel public.profiles belum tersedia. Terapkan migration 001 terlebih dahulu.';
  end if;
  if to_regprocedure('private.has_any_role(text[])') is null then
    raise exception 'Fungsi private.has_any_role(text[]) belum tersedia. Terapkan migration 001 terlebih dahulu.';
  end if;
  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise exception 'Supabase Storage belum aktif atau tabel Storage tidak tersedia.';
  end if;
end;
$preflight$;

create table if not exists public.archive_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 180),
  description text not null default '' check (length(description) <= 2000),
  category text not null default 'lainnya'
    check (category in ('administrasi', 'program_kerja', 'laporan', 'surat', 'lainnya')),
  visibility text not null default 'internal'
    check (visibility in ('public', 'internal')),
  document_date date,
  original_name text not null check (length(trim(original_name)) between 1 and 180),
  storage_path text not null unique,
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 20971520),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists archive_documents_date_idx
  on public.archive_documents (document_date desc nulls last, created_at desc);
create index if not exists archive_documents_category_idx
  on public.archive_documents (category, created_at desc);
create index if not exists archive_documents_visibility_idx
  on public.archive_documents (visibility, created_at desc);

alter table public.archive_documents enable row level security;
revoke all on table public.archive_documents from anon, authenticated;
grant select on table public.archive_documents to anon, authenticated;
grant insert, update, delete on table public.archive_documents to authenticated;

drop policy if exists "Arsip publik dapat dibaca semua orang" on public.archive_documents;
drop policy if exists "Pengurus membaca seluruh arsip" on public.archive_documents;
drop policy if exists "Pengurus menambahkan dokumen arsip" on public.archive_documents;
drop policy if exists "Pengurus memperbarui dokumen arsip" on public.archive_documents;
drop policy if exists "Pengurus menghapus dokumen arsip" on public.archive_documents;

create policy "Arsip publik dapat dibaca semua orang"
on public.archive_documents
for select to anon, authenticated
using (visibility = 'public');

create policy "Pengurus membaca seluruh arsip"
on public.archive_documents
for select to authenticated
using ((select private.has_any_role(array['admin', 'editor', 'treasurer'])));

create policy "Pengurus menambahkan dokumen arsip"
on public.archive_documents
for insert to authenticated
with check (
  (select private.has_any_role(array['admin', 'editor', 'treasurer']))
  and uploaded_by = (select auth.uid())
);

create policy "Pengurus memperbarui dokumen arsip"
on public.archive_documents
for update to authenticated
using ((select private.has_any_role(array['admin', 'editor', 'treasurer'])))
with check ((select private.has_any_role(array['admin', 'editor', 'treasurer'])));

create policy "Pengurus menghapus dokumen arsip"
on public.archive_documents
for delete to authenticated
using ((select private.has_any_role(array['admin', 'editor', 'treasurer'])));

-- Bucket privat. Akses publik diberikan hanya untuk objek yang metadata-nya
-- ditandai visibility='public'.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'kemenag-arsip',
  'kemenag-arsip',
  false,
  20971520,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Bersihkan policy bernama sama agar migration aman diterapkan ulang.
drop policy if exists "Arsip Storage membaca dokumen publik" on storage.objects;
drop policy if exists "Pengurus Storage membaca dokumen arsip" on storage.objects;
drop policy if exists "Pengurus Storage mengunggah dokumen arsip" on storage.objects;
drop policy if exists "Pengurus Storage menghapus dokumen arsip" on storage.objects;

create policy "Arsip Storage membaca dokumen publik"
on storage.objects
for select to anon, authenticated
using (
  bucket_id = 'kemenag-arsip'
  and exists (
    select 1
    from public.archive_documents d
    where d.storage_path = name
      and d.visibility = 'public'
  )
);

create policy "Pengurus Storage membaca dokumen arsip"
on storage.objects
for select to authenticated
using (
  bucket_id = 'kemenag-arsip'
  and (select private.has_any_role(array['admin', 'editor', 'treasurer']))
  and exists (
    select 1
    from public.archive_documents d
    where d.storage_path = name
  )
);

create policy "Pengurus Storage mengunggah dokumen arsip"
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'kemenag-arsip'
  and (select private.has_any_role(array['admin', 'editor', 'treasurer']))
);

create policy "Pengurus Storage menghapus dokumen arsip"
on storage.objects
for delete to authenticated
using (
  bucket_id = 'kemenag-arsip'
  and (select private.has_any_role(array['admin', 'editor', 'treasurer']))
);

commit;

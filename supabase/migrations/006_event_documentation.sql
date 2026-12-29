-- Kemenag OSPAI V1.7 — Dokumentasi Acara
-- Album dan metadata media dengan Supabase Storage privat.
-- Prasyarat: migration 001 (profiles, events, private.has_any_role, auth) sudah berhasil.
-- File ini hanya menambah objek khusus Dokumentasi. Tidak mengubah migration 001–005,
-- tabel meeting_minutes/cash_transactions, atau bucket Notulensi/Uang Kas.
--
-- Batas file per bucket dibuat 48.000.000 byte agar tetap di bawah batas global
-- 50 MB yang berlaku pada proyek Supabase Free. Batas foto aplikasi/DB: 15.000.000 byte.
-- Untuk file di atas 6 MB, aplikasi sebaiknya menggunakan TUS Resumable Upload.

begin;

-- 1. Validasi prasyarat agar migration gagal dengan pesan yang jelas.
do $preflight$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'Tabel public.profiles belum tersedia. Jalankan migration 001 terlebih dahulu.';
  end if;

  if to_regclass('public.events') is null then
    raise exception 'Tabel public.events belum tersedia. Jalankan migration 001 terlebih dahulu.';
  end if;

  if to_regprocedure('private.has_any_role(text[])') is null then
    raise exception 'Fungsi private.has_any_role(text[]) belum tersedia. Jalankan migration 001 terlebih dahulu.';
  end if;

  if to_regprocedure('public.set_updated_at()') is null then
    raise exception 'Fungsi public.set_updated_at() belum tersedia. Jalankan migration 001 terlebih dahulu.';
  end if;

  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise exception 'Supabase Storage belum aktif atau tabel Storage tidak tersedia.';
  end if;
end;
$preflight$;

-- 2. Album kegiatan.
create table if not exists public.event_documentation_albums (
  id uuid primary key default gen_random_uuid(),
  event_id text references public.events(id) on delete set null,
  title text not null
    check (length(trim(title)) between 3 and 160),
  category text not null default 'Kegiatan'
    check (length(trim(category)) between 1 and 80),
  event_date date not null,
  location text
    check (location is null or length(location) <= 200),
  description text not null default ''
    check (length(description) <= 3000),
  status text not null default 'active'
    check (status in ('active', 'archived')),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists event_documentation_albums_date_idx
  on public.event_documentation_albums (event_date desc, created_at desc);

create index if not exists event_documentation_albums_status_date_idx
  on public.event_documentation_albums (status, event_date desc);

create index if not exists event_documentation_albums_category_idx
  on public.event_documentation_albums (category, event_date desc);

create index if not exists event_documentation_albums_event_id_idx
  on public.event_documentation_albums (event_id)
  where event_id is not null;

-- 3. Metadata foto/video.
-- FK album menggunakan RESTRICT agar album tidak terhapus sebelum media ditangani.
-- Aplikasi harus menghapus objek Storage terlebih dahulu, kemudian metadata media,
-- baru menghapus album. Ini mencegah metadata hilang sementara file masih tertinggal.
create table if not exists public.event_documentation_media (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null
    references public.event_documentation_albums(id) on delete restrict,
  media_type text not null
    check (media_type in ('image', 'video')),
  storage_path text not null unique
    check (length(storage_path) between 10 and 500),
  original_name text not null
    check (length(trim(original_name)) between 1 and 255),
  mime_type text not null,
  file_size bigint not null
    check (file_size between 1 and 48000000),
  caption text not null default ''
    check (length(caption) <= 1000),
  is_cover boolean not null default false,
  sort_order integer not null default 0
    check (sort_order between 0 and 100000),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),

  constraint event_documentation_media_mime_size_check check (
    (
      media_type = 'image'
      and mime_type in ('image/jpeg', 'image/png', 'image/webp')
      and file_size between 1 and 15000000
    )
    or
    (
      media_type = 'video'
      and mime_type in ('video/mp4', 'video/webm', 'video/quicktime')
      and file_size between 1 and 48000000
    )
  ),

  constraint event_documentation_cover_must_be_image
    check (not is_cover or media_type = 'image')
);

create index if not exists event_documentation_media_album_order_idx
  on public.event_documentation_media (album_id, sort_order, created_at);

create index if not exists event_documentation_media_type_idx
  on public.event_documentation_media (media_type, created_at desc);

create index if not exists event_documentation_media_created_by_idx
  on public.event_documentation_media (created_by);

-- Maksimal satu cover untuk setiap album. Cover hanya boleh berupa gambar.
create unique index if not exists event_documentation_one_cover_per_album_idx
  on public.event_documentation_media (album_id)
  where is_cover = true;

-- 4. Trigger penjaga metadata album.
-- created_by, id, dan created_at tidak dapat diganti melalui UPDATE.
create or replace function public.guard_event_documentation_album()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is null then
      raise exception 'Sesi login diperlukan untuk membuat album.';
    end if;

    new.created_by := (select auth.uid());
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.id is distinct from old.id
     or (new.created_by is distinct from old.created_by and new.created_by is not null)
     or new.created_at is distinct from old.created_at then
    raise exception 'Identitas album, pembuat, dan waktu pembuatan tidak dapat diganti.';
  end if;
  -- FK ON DELETE SET NULL tetap dapat membersihkan referensi Auth yang dihapus.

  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function public.guard_event_documentation_album() from public, anon, authenticated;

drop trigger if exists event_documentation_albums_guard on public.event_documentation_albums;
create trigger event_documentation_albums_guard
before insert or update on public.event_documentation_albums
for each row execute function public.guard_event_documentation_album();

-- 5. Trigger penjaga metadata media.
-- Jalur file wajib berbentuk {auth.uid}/{album_uuid}/{nama-file}.
-- Data teknis file tidak dapat diganti setelah dicatat; caption, cover, dan urutan boleh diedit.
create or replace function public.guard_event_documentation_media()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_parts text[];
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is null then
      raise exception 'Sesi login diperlukan untuk mendaftarkan media.';
    end if;

    v_parts := string_to_array(new.storage_path, '/');

    if coalesce(array_length(v_parts, 1), 0) <> 3
       or v_parts[1] <> (select auth.uid())::text
       or v_parts[2] <> new.album_id::text
       or coalesce(v_parts[3], '') = ''
       or v_parts[3] !~ '^[A-Za-z0-9._-]{1,140}$' then
      raise exception 'Jalur Storage harus berbentuk UUID pengguna/UUID album/nama-file yang aman.';
    end if;

    new.created_by := (select auth.uid());
    new.created_at := now();
    return new;
  end if;

  if new.id is distinct from old.id
     or new.album_id is distinct from old.album_id
     or new.media_type is distinct from old.media_type
     or new.storage_path is distinct from old.storage_path
     or new.original_name is distinct from old.original_name
     or new.mime_type is distinct from old.mime_type
     or new.file_size is distinct from old.file_size
     or (new.created_by is distinct from old.created_by and new.created_by is not null)
     or new.created_at is distinct from old.created_at then
    raise exception 'Identitas, lokasi Storage, dan metadata teknis file tidak dapat diganti.';
  end if;
  -- FK ON DELETE SET NULL tetap dapat membersihkan referensi Auth yang dihapus.

  return new;
end;
$function$;

revoke all on function public.guard_event_documentation_media() from public, anon, authenticated;

drop trigger if exists event_documentation_media_guard on public.event_documentation_media;
create trigger event_documentation_media_guard
before insert or update on public.event_documentation_media
for each row execute function public.guard_event_documentation_media();

-- 6. RLS tabel album dan media.
alter table public.event_documentation_albums enable row level security;
alter table public.event_documentation_media enable row level security;

revoke all on table public.event_documentation_albums from anon, authenticated;
revoke all on table public.event_documentation_media from anon, authenticated;

grant select, insert, update, delete
  on table public.event_documentation_albums to authenticated;

grant select, insert, update, delete
  on table public.event_documentation_media to authenticated;

drop policy if exists "event_documentation_albums_read_members" on public.event_documentation_albums;
drop policy if exists "event_documentation_albums_create_managers" on public.event_documentation_albums;
drop policy if exists "event_documentation_albums_update_managers" on public.event_documentation_albums;
drop policy if exists "event_documentation_albums_delete_managers" on public.event_documentation_albums;

create policy "event_documentation_albums_read_members"
on public.event_documentation_albums
for select to authenticated
using ((select private.has_any_role(array['admin', 'editor', 'treasurer'])));

create policy "event_documentation_albums_create_managers"
on public.event_documentation_albums
for insert to authenticated
with check (
  (select private.has_any_role(array['admin', 'editor']))
  and created_by = (select auth.uid())
);

create policy "event_documentation_albums_update_managers"
on public.event_documentation_albums
for update to authenticated
using ((select private.has_any_role(array['admin', 'editor'])))
with check ((select private.has_any_role(array['admin', 'editor'])));

create policy "event_documentation_albums_delete_managers"
on public.event_documentation_albums
for delete to authenticated
using ((select private.has_any_role(array['admin', 'editor'])));

drop policy if exists "event_documentation_media_read_members" on public.event_documentation_media;
drop policy if exists "event_documentation_media_create_managers" on public.event_documentation_media;
drop policy if exists "event_documentation_media_update_managers" on public.event_documentation_media;
drop policy if exists "event_documentation_media_delete_managers" on public.event_documentation_media;

create policy "event_documentation_media_read_members"
on public.event_documentation_media
for select to authenticated
using ((select private.has_any_role(array['admin', 'editor', 'treasurer'])));

create policy "event_documentation_media_create_managers"
on public.event_documentation_media
for insert to authenticated
with check (
  (select private.has_any_role(array['admin', 'editor']))
  and created_by = (select auth.uid())
  and exists (
    select 1
    from public.event_documentation_albums album
    where album.id = album_id
      and album.status = 'active'
  )
);

create policy "event_documentation_media_update_managers"
on public.event_documentation_media
for update to authenticated
using (
  (select private.has_any_role(array['admin', 'editor']))
  and exists (
    select 1
    from public.event_documentation_albums album
    where album.id = album_id
      and album.status = 'active'
  )
)
with check (
  (select private.has_any_role(array['admin', 'editor']))
  and exists (
    select 1
    from public.event_documentation_albums album
    where album.id = album_id
      and album.status = 'active'
  )
);

create policy "event_documentation_media_delete_managers"
on public.event_documentation_media
for delete to authenticated
using ((select private.has_any_role(array['admin', 'editor'])));

-- 7. Bucket Storage privat khusus Dokumentasi Acara.
-- Batas 48.000.000 byte berada di bawah batas global 50 MB pada paket Free.
insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'event-documentation',
  'event-documentation',
  false,
  48000000,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'video/mp4',
    'video/webm',
    'video/quicktime'
  ]
)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 8. Policy Storage.
-- Anggota terdaftar boleh membaca objek yang sudah memiliki metadata.
-- Upload dan penghapusan hanya admin/editor.
-- Upload path: {auth.uid}/{album_uuid}/{random-file-name}.
drop policy if exists "event_documentation_storage_read_members" on storage.objects;
drop policy if exists "event_documentation_storage_upload_managers" on storage.objects;
drop policy if exists "event_documentation_storage_delete_managers" on storage.objects;

create policy "event_documentation_storage_read_members"
on storage.objects
for select to authenticated
using (
  bucket_id = 'event-documentation'
  and (select private.has_any_role(array['admin', 'editor', 'treasurer']))
  and exists (
    select 1
    from public.event_documentation_media media
    where media.storage_path = name
  )
);

create policy "event_documentation_storage_upload_managers"
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'event-documentation'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] is not null
  and (select private.has_any_role(array['admin', 'editor']))
  and exists (
    select 1
    from public.event_documentation_albums album
    where album.id::text = (storage.foldername(name))[2]
      and album.status = 'active'
  )
);

create policy "event_documentation_storage_delete_managers"
on storage.objects
for delete to authenticated
using (
  bucket_id = 'event-documentation'
  and (storage.foldername(name))[2] is not null
  and (select private.has_any_role(array['admin', 'editor']))
  and exists (
    select 1
    from public.event_documentation_albums album
    where album.id::text = (storage.foldername(name))[2]
  )
);

-- Tidak dibuat policy UPDATE Storage: unggahan menggunakan nama objek baru
-- dan upsert=false. Penggantian file dilakukan melalui hapus + unggah file baru.

commit;

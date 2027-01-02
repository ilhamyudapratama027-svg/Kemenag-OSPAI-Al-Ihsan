begin;

-- Migration 009: Anggota Divisi Kemenag OSPAI.
-- Semua anggota terautentikasi dapat membaca daftar anggota.
-- Pengelolaan profil dibatasi untuk role admin/editor.
-- Foto disimpan di bucket privat dan diakses dengan signed URL.

do $preflight$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'Tabel public.profiles belum tersedia. Terapkan migration 001 terlebih dahulu.';
  end if;
  if to_regprocedure('private.has_any_role(text[])') is null then
    raise exception 'Fungsi private.has_any_role(text[]) belum tersedia.';
  end if;
  if to_regprocedure('public.set_updated_at()') is null then
    raise exception 'Fungsi public.set_updated_at() belum tersedia.';
  end if;
  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise exception 'Supabase Storage belum aktif atau tabel Storage tidak tersedia.';
  end if;
end;
$preflight$;

create table if not exists public.division_members (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  position text not null check (length(trim(position)) between 2 and 120),
  bio text not null default '' check (length(bio) <= 1000),
  instagram_url text,
  photo_path text not null unique,
  sort_order integer not null default 100 check (sort_order between 0 and 10000),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint division_members_instagram_url_check check (
    instagram_url is null
    or instagram_url ~ '^https://(www\\.)?instagram\\.com/[A-Za-z0-9._]+/?$'
  )
);

create index if not exists division_members_active_order_idx
  on public.division_members (is_active, sort_order, full_name);

create index if not exists division_members_name_idx
  on public.division_members (full_name);

drop trigger if exists division_members_set_updated_at on public.division_members;
create trigger division_members_set_updated_at
before update on public.division_members
for each row execute function public.set_updated_at();

alter table public.division_members enable row level security;
revoke all on table public.division_members from anon, authenticated;
grant select on table public.division_members to authenticated;
grant insert, update, delete on table public.division_members to authenticated;

drop policy if exists "Anggota membaca daftar anggota divisi" on public.division_members;
drop policy if exists "Admin editor menambah anggota divisi" on public.division_members;
drop policy if exists "Admin editor mengubah anggota divisi" on public.division_members;
drop policy if exists "Admin editor menghapus anggota divisi" on public.division_members;

create policy "Anggota membaca daftar anggota divisi"
on public.division_members
for select to authenticated
using ((select private.has_any_role(array['admin', 'editor', 'treasurer'])));

create policy "Admin editor menambah anggota divisi"
on public.division_members
for insert to authenticated
with check (
  (select private.has_any_role(array['admin', 'editor']))
  and created_by = (select auth.uid())
);

create policy "Admin editor mengubah anggota divisi"
on public.division_members
for update to authenticated
using ((select private.has_any_role(array['admin', 'editor'])))
with check ((select private.has_any_role(array['admin', 'editor'])));

create policy "Admin editor menghapus anggota divisi"
on public.division_members
for delete to authenticated
using ((select private.has_any_role(array['admin', 'editor'])));

-- Bucket foto bersifat privat. Tidak ada akses anon.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'division-member-photos',
  'division-member-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Anggota membaca foto anggota divisi" on storage.objects;
drop policy if exists "Admin editor mengunggah foto anggota divisi" on storage.objects;
drop policy if exists "Admin editor menghapus foto anggota divisi" on storage.objects;

create policy "Anggota membaca foto anggota divisi"
on storage.objects
for select to authenticated
using (
  bucket_id = 'division-member-photos'
  and (select private.has_any_role(array['admin', 'editor', 'treasurer']))
);

create policy "Admin editor mengunggah foto anggota divisi"
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'division-member-photos'
  and (storage.foldername(name))[1] = 'members'
  and (select private.has_any_role(array['admin', 'editor']))
);

create policy "Admin editor menghapus foto anggota divisi"
on storage.objects
for delete to authenticated
using (
  bucket_id = 'division-member-photos'
  and (storage.foldername(name))[1] = 'members'
  and (select private.has_any_role(array['admin', 'editor']))
);

commit;

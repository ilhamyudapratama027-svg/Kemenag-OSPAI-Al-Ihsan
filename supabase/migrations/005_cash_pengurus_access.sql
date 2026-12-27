-- Kemenag OSPAI V1.6.1 — Satu tingkat kewenangan untuk seluruh pengurus.
-- Jalankan SETELAH migration 004_cash_management.sql berhasil.
-- admin, editor, dan treasurer adalah profil pengurus aktif yang memiliki hak kas setara.
-- Setiap orang tetap menggunakan akun Auth pribadi agar audit mencatat pelaku sebenarnya.
-- Transaksi tidak dihapus permanen; pembatalan wajib menyertakan alasan.

begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'Tabel public.profiles belum tersedia.';
  end if;
  if to_regprocedure('private.has_any_role(text[])') is null then
    raise exception 'Fungsi private.has_any_role(text[]) belum tersedia.';
  end if;
  if to_regclass('public.cash_transactions') is null
     or to_regclass('public.cash_transaction_audit') is null then
    raise exception 'Tabel Uang Kas belum tersedia. Jalankan migration 004 terlebih dahulu.';
  end if;
  if to_regclass('storage.objects') is null then
    raise exception 'Supabase Storage belum tersedia.';
  end if;
end;
$$;

-- Semua profil pengurus yang terdaftar mendapat hak yang sama atas buku kas.
drop policy if exists "Admin bendahara membaca buku kas" on public.cash_transactions;
drop policy if exists "Admin bendahara menambah transaksi kas sendiri" on public.cash_transactions;
drop policy if exists "Admin bendahara mengubah transaksi kas sesuai kewenangan" on public.cash_transactions;

create policy "Pengurus membaca buku kas"
on public.cash_transactions for select to authenticated
using ((select private.has_any_role(array['admin', 'editor', 'treasurer'])));

create policy "Pengurus menambah transaksi kas"
on public.cash_transactions for insert to authenticated
with check (
  (select private.has_any_role(array['admin', 'editor', 'treasurer']))
  and created_by = (select auth.uid())
  and status = 'posted'
);

create policy "Pengurus mengubah transaksi kas"
on public.cash_transactions for update to authenticated
using ((select private.has_any_role(array['admin', 'editor', 'treasurer'])))
with check ((select private.has_any_role(array['admin', 'editor', 'treasurer'])));

-- Jejak audit dapat dibaca seluruh pengurus.
drop policy if exists "Admin bendahara membaca audit buku kas" on public.cash_transaction_audit;
create policy "Pengurus membaca audit buku kas"
on public.cash_transaction_audit for select to authenticated
using ((select private.has_any_role(array['admin', 'editor', 'treasurer'])));

-- Seluruh pengurus dapat membaca dan mengunggah bukti.
drop policy if exists "Admin bendahara membaca bukti kas" on storage.objects;
drop policy if exists "Admin bendahara mengunggah bukti kas miliknya" on storage.objects;
drop policy if exists "Admin bendahara menghapus bukti kas belum terhubung" on storage.objects;

create policy "Pengurus membaca bukti kas"
on storage.objects for select to authenticated
using (
  bucket_id = 'cash-transaction-receipts'
  and (select private.has_any_role(array['admin', 'editor', 'treasurer']))
);

create policy "Pengurus mengunggah bukti kas miliknya"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'cash-transaction-receipts'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select private.has_any_role(array['admin', 'editor', 'treasurer']))
);

-- Pengurus hanya dapat membersihkan file yatim (belum terkait transaksi)
-- yang berada pada folder unggahannya sendiri. File bukti terpasang immutable.
create policy "Pengurus menghapus bukti kas yatim miliknya"
on storage.objects for delete to authenticated
using (
  bucket_id = 'cash-transaction-receipts'
  and (select private.has_any_role(array['admin', 'editor', 'treasurer']))
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not exists (
    select 1
    from public.cash_transactions tx
    where tx.receipt_path = storage.objects.name
  )
);

-- Validasi database: semua pengurus dapat membatalkan dengan alasan,
-- tetapi tidak dapat mengubah identitas pembuat/waktu atau mengganti bukti terpasang.
create or replace function public.guard_cash_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'posted' then
      raise exception 'Transaksi baru harus berstatus posted.';
    end if;
    new.created_by := (select auth.uid());
    new.updated_by := null;
    new.void_reason := null;
    new.voided_by := null;
    new.voided_at := null;

    if new.receipt_path is not null then
      if split_part(new.receipt_path, '/', 1) <> (select auth.uid())::text
         or split_part(new.receipt_path, '/', 2) <> new.id::text then
        raise exception 'Jalur bukti transaksi tidak sesuai dengan pengguna dan transaksi.';
      end if;
    end if;
    return new;
  end if;

  if old.status = 'voided' then
    raise exception 'Transaksi yang sudah dibatalkan tidak dapat diubah kembali.';
  end if;

  if new.id is distinct from old.id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Identitas transaksi, pembuat, dan waktu pencatatan tidak dapat diubah.';
  end if;

  if row(new.receipt_path, new.receipt_name, new.receipt_mime, new.receipt_size)
     is distinct from row(old.receipt_path, old.receipt_name, old.receipt_mime, old.receipt_size) then
    if old.receipt_path is not null then
      raise exception 'Bukti transaksi yang sudah terpasang tidak dapat diganti atau dihapus.';
    end if;
    if new.receipt_path is not null then
      if split_part(new.receipt_path, '/', 1) <> (select auth.uid())::text
         or split_part(new.receipt_path, '/', 2) <> new.id::text then
        raise exception 'Jalur bukti transaksi tidak sesuai dengan pengguna dan transaksi.';
      end if;
    end if;
  end if;

  if new.status = 'voided' then
    if length(trim(coalesce(new.void_reason, ''))) < 8 then
      raise exception 'Alasan pembatalan minimal 8 karakter.';
    end if;
    new.voided_by := (select auth.uid());
    new.voided_at := now();
  else
    new.void_reason := null;
    new.voided_by := null;
    new.voided_at := null;
  end if;

  new.updated_by := (select auth.uid());
  return new;
end;
$$;

revoke all on function public.guard_cash_transaction() from public, anon, authenticated;

commit;

begin;

drop policy if exists "Agenda bawaan tidak dapat dihapus"
on public.events;

create policy "Agenda bawaan tidak dapat dihapus"
on public.events
as restrictive
for delete
to authenticated
using (
    id not in (
        'haul',
        'nisfu-syaban',
        'milad-isra-miraj',
        'berlian',
        'ziarah-kubro',
        'istighosah'
    )
);

commit;

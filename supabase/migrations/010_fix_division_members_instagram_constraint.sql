alter table public.division_members
  drop constraint if exists division_members_instagram_url_check;

alter table public.division_members
  add constraint division_members_instagram_url_check
  check (
    instagram_url is null
    or instagram_url ~ '^https://(www[.])?instagram[.]com/[A-Za-z0-9._]+/?$'
);

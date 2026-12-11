-- 002 · stamps_and_grants — NOT applied yet (needs the owner's go-ahead)
-- 1. Records what the live database already runs: activity_stamp and
--    records_stamp were changed by hand after 001 so a script run by the
--    database itself (SQL editor, service role) keeps the email it is given;
--    only a signed-in person's request is stamped with their own email.
-- 2. Closes two table rights 001 left on activity (REFERENCES, TRIGGER).
-- No table, policy or row changes. Safe to run again.

create or replace function private.activity_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated'
     and (coalesce(private.my_role(), '') <> 'Owner' or coalesce(new.user_email, '') = '') then
    new.user_email := private.my_email();
  end if;
  new.user_email  := lower(coalesce(new.user_email, ''));
  new.inserted_at := now();
  if new.at is null or new.at > now() + interval '10 minutes' then new.at := now(); end if;
  return new;
end $$;

create or replace function private.records_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated'
     and (coalesce(private.my_role(), '') <> 'Owner' or coalesce(new.user_email, '') = '') then
    new.user_email := private.my_email();
  end if;
  new.user_email := lower(coalesce(new.user_email, ''));
  new.updated_at := now();
  return new;
end $$;

revoke references, trigger on public.activity from authenticated;
revoke execute on all functions in schema private from public, anon;

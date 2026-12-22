-- 006 · security_hardening — NOT applied yet (needs the owner's go-ahead)
-- 1. Who you are comes from the Google identity Supabase verified
--    (auth.identities), not from the email written in the session. An account
--    whose email was changed, or that got in some other way, is nobody here.
-- 2. Least privilege: signed-in people lose table rights the site never uses
--    (TRUNCATE skips Row Level Security), and a table added later starts closed.
-- 3. security_log: every change to the Access list, and every Google account
--    that tried to get in without being on it. Written by the database itself;
--    only the Owner reads it; nobody can edit or delete it from the site.
-- 4. Length limits the database checks itself, whatever the browser sends.
-- No row is changed. Safe to run again.

-- ------------------------------------------------------------------ 1 · identity
create or replace function private.my_email()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select lower(i.identity_data ->> 'email')
      from auth.identities i
     where i.user_id = auth.uid()
       and i.provider = 'google'
       and i.identity_data ->> 'email_verified' = 'true'
     order by i.last_sign_in_at desc nulls last
     limit 1), '')
$$;
revoke execute on function private.my_email() from public, anon;
grant execute on function private.my_email() to authenticated;

-- ------------------------------------------------------------------ 2 · least privilege
revoke truncate, references, trigger on public.activity, public.statements, public.flags from authenticated;
do $$ begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on public.members, public.activity, public.records, public.shared, public.statements, public.flags from authenticated';
  end if;
end $$;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

-- ------------------------------------------------------------------ 3 · security log
create table if not exists public.security_log (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  kind   text not null,
  actor  text not null default '',            -- who did it ('database' = SQL editor or a script)
  target text not null default '',            -- whose access it is about
  detail text not null default '',
  constraint security_log_kind_ok check (kind in ('member_added', 'member_changed', 'member_removed', 'denied_signin'))
);
create index if not exists security_log_at_idx on public.security_log (at desc);
create index if not exists security_log_kind_idx on public.security_log (kind, actor, at desc);
alter table public.security_log enable row level security;
revoke all on public.security_log from anon, authenticated, public;
grant select on public.security_log to authenticated;
drop policy if exists security_log_read on public.security_log;
create policy security_log_read on public.security_log for select to authenticated
  using ((select private.my_role()) = 'Owner');
-- no insert, update or delete for anyone: only the two functions below write

create or replace function private.members_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who text := coalesce(nullif(private.my_email(), ''), 'database');
  d text := '';
begin
  if tg_op = 'INSERT' then
    insert into public.security_log (kind, actor, target, detail) values ('member_added', who, new.email,
      new.role || ' · ' || array_to_string(new.tools, ', ') || case when new.can_add then ' · can add people' else '' end);
  elsif tg_op = 'DELETE' then
    insert into public.security_log (kind, actor, target, detail) values ('member_removed', who, old.email, old.role);
  else
    if new.email is distinct from old.email then d := d || 'email ' || old.email || ' → ' || new.email || ' · '; end if;
    if new.role is distinct from old.role then d := d || old.role || ' → ' || new.role || ' · '; end if;
    if not (new.tools <@ old.tools and old.tools <@ new.tools) then
      d := d || 'tools: ' || array_to_string(old.tools, ', ') || ' → ' || array_to_string(new.tools, ', ') || ' · ';
    end if;
    if new.can_add is distinct from old.can_add then d := d || case when new.can_add then 'can add people' else 'can no longer add people' end || ' · '; end if;
    if d <> '' then
      insert into public.security_log (kind, actor, target, detail) values ('member_changed', who, new.email, left(rtrim(d, ' ·'), 1000));
    end if;
  end if;
  return null;
end $$;
drop trigger if exists members_audit on public.members;
create trigger members_audit after insert or update or delete on public.members
  for each row execute function private.members_audit();
revoke execute on function private.members_audit() from public, anon, authenticated;

-- the sign-in page calls this when the Access list refuses a Google account.
-- The email is the one Google verified, never one the browser sends; at most
-- 10 lines an account a day and 300 a day in all, so nobody can fill the log.
create or replace function public.report_denied()
returns void language plpgsql security definer set search_path = '' as $$
declare e text := private.my_email();
begin
  if e = '' or private.my_role() is not null then return; end if;
  if (select count(*) from public.security_log l where l.kind = 'denied_signin' and l.actor = e and l.at > now() - interval '1 day') >= 10
     or (select count(*) from public.security_log l where l.kind = 'denied_signin' and l.at > now() - interval '1 day') >= 300 then return; end if;
  insert into public.security_log (kind, actor, target, detail) values ('denied_signin', e, e,
    case when exists (select 1 from public.members m where m.email = e) then 'stopped member' else 'not on the Access list' end);
end $$;
revoke execute on function public.report_denied() from public, anon;
grant execute on function public.report_denied() to authenticated;

-- ------------------------------------------------------------------ 4 · limits
alter table public.members    drop constraint if exists members_text_len;
alter table public.members    add  constraint members_text_len    check (char_length(email) <= 254 and char_length(array_to_string(tools, ',')) <= 2000);
alter table public.shared     drop constraint if exists shared_text_len;
alter table public.shared     add  constraint shared_text_len     check (char_length(tool) between 1 and 64 and char_length(key) between 1 and 200);
alter table public.flags      drop constraint if exists flags_text_len;
alter table public.flags      add  constraint flags_text_len      check (char_length(note) <= 4000 and char_length(merchant) <= 500 and char_length(archive_id) <= 200);
alter table public.statements drop constraint if exists statements_text_len;
alter table public.statements add  constraint statements_text_len check (char_length(sig) <= 200 and char_length(source) <= 500 and char_length(archive_id) <= 200 and rows_n between 0 and 2000000);

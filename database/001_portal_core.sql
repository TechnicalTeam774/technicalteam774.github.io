-- 001 · portal_core — applied to kashier-finops on 2026-12-11 (migration 20261211150004)
-- Kashier · Financial Ops portal — core tables and access rules.
-- Everything is closed by default (RLS on every table, nothing for anon);
-- a signed-in Google account gets data only if its email is an active member.
-- Kept here as the record of what the live database holds. Do not run again.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- the caller's email, only when the session comes from Google sign-in
create or replace function private.my_email()
returns text language sql stable set search_path = '' as $$
  select case
    when coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ? 'google'
      or coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', '') = 'google'
    then lower(coalesce(auth.jwt() ->> 'email', ''))
    else ''
  end
$$;

-- ---------------------------------------------------------------- members
create table public.members (
  email      text primary key,
  name       text not null default '',
  role       text not null default 'Editor',
  tools      text[] not null default '{}',
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  constraint members_email_ok check (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint members_role_ok  check (role in ('Owner', 'Admin', 'Editor', 'Viewer', 'Disabled')),
  constraint members_name_len check (char_length(name) <= 120),
  constraint members_tools_n  check (cardinality(tools) <= 50)
);

create or replace function private.my_role()
returns text language sql stable security definer set search_path = '' as $$
  select m.role from public.members m
   where private.my_email() <> '' and m.email = private.my_email() and m.role <> 'Disabled'
$$;

create or replace function private.my_tools()
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce((select m.tools from public.members m
                    where private.my_email() <> '' and m.email = private.my_email() and m.role <> 'Disabled'), '{}'::text[])
$$;

create or replace function private.members_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.email      := lower(btrim(new.email));
  new.updated_by := private.my_email();
  new.updated_at := now();
  return new;
end $$;
create trigger members_stamp before insert or update on public.members
  for each row execute function private.members_stamp();

-- the portal always keeps an owner
create or replace function private.members_keep_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.members where role = 'Owner') then
    raise exception 'The portal must keep at least one Owner';
  end if;
  return null;
end $$;
create trigger members_keep_owner after update or delete on public.members
  for each statement execute function private.members_keep_owner();

alter table public.members enable row level security;
create policy members_read   on public.members for select to authenticated
  using (email = (select private.my_email()) or (select private.my_role()) = 'Owner');
create policy members_insert on public.members for insert to authenticated
  with check ((select private.my_role()) = 'Owner');
create policy members_update on public.members for update to authenticated
  using ((select private.my_role()) = 'Owner') with check ((select private.my_role()) = 'Owner');
create policy members_delete on public.members for delete to authenticated
  using ((select private.my_role()) = 'Owner');

-- --------------------------------------------------------------- activity
create table public.activity (
  id          text primary key,
  at          timestamptz not null default now(),
  user_email  text not null default '',
  tool        text not null,
  action      text not null,
  detail      text not null default '',
  inserted_at timestamptz not null default now(),
  constraint activity_id_len     check (char_length(id) between 1 and 64),
  constraint activity_tool_len   check (char_length(tool) between 1 and 64),
  constraint activity_action_len check (char_length(action) between 1 and 200),
  constraint activity_detail_len check (char_length(detail) <= 4000)
);
create index activity_at_idx   on public.activity (at desc);
create index activity_user_idx on public.activity (user_email, at desc);
create index activity_tool_idx on public.activity (tool, at desc);

create or replace function private.activity_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- only the owner may file history in someone else's name (moving the old log in)
  if coalesce(private.my_role(), '') <> 'Owner' or coalesce(new.user_email, '') = '' then
    new.user_email := private.my_email();
  end if;
  new.user_email  := lower(new.user_email);
  new.inserted_at := now();
  if new.at is null or new.at > now() + interval '10 minutes' then new.at := now(); end if;
  return new;
end $$;
create trigger activity_stamp before insert on public.activity
  for each row execute function private.activity_stamp();

alter table public.activity enable row level security;
create policy activity_read on public.activity for select to authenticated
  using ((select private.my_role()) is not null and (
         user_email = (select private.my_email())
      or (select private.my_role()) in ('Owner', 'Admin')
      or array[tool] <@ (select private.my_tools())));
create policy activity_insert on public.activity for insert to authenticated
  with check ((select private.my_role()) is not null);
-- no update or delete: the log is append-only, for everyone

-- ---------------------------------------------------------------- records
-- each person's saved tool data: one row per saved key, the value as stored
create table public.records (
  user_email text not null,
  key        text not null,
  tool       text not null,
  value      text,
  bytes      integer generated always as (octet_length(coalesce(value, ''))) stored,
  updated_at timestamptz not null default now(),
  primary key (user_email, key),
  constraint records_key_len    check (char_length(key) between 1 and 200),
  constraint records_tool_len   check (char_length(tool) between 1 and 64),
  constraint records_value_size check (octet_length(coalesce(value, '')) <= 8000000)
);
create index records_tool_idx on public.records (tool);

create or replace function private.records_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.my_role(), '') <> 'Owner' or coalesce(new.user_email, '') = '' then
    new.user_email := private.my_email();
  end if;
  new.user_email := lower(new.user_email);
  new.updated_at := now();
  return new;
end $$;
create trigger records_stamp before insert or update on public.records
  for each row execute function private.records_stamp();

alter table public.records enable row level security;
create policy records_read on public.records for select to authenticated
  using ((select private.my_role()) is not null
     and (user_email = (select private.my_email()) or (select private.my_role()) = 'Owner'));
create policy records_insert on public.records for insert to authenticated
  with check ((select private.my_role()) in ('Owner', 'Admin', 'Editor')
     and (user_email = (select private.my_email()) or (select private.my_role()) = 'Owner')
     and (tool = 'portal' or (select private.my_role()) in ('Owner', 'Admin') or array[tool] <@ (select private.my_tools())));
create policy records_update on public.records for update to authenticated
  using ((select private.my_role()) in ('Owner', 'Admin', 'Editor')
     and (user_email = (select private.my_email()) or (select private.my_role()) = 'Owner'))
  with check ((select private.my_role()) in ('Owner', 'Admin', 'Editor')
     and (user_email = (select private.my_email()) or (select private.my_role()) = 'Owner')
     and (tool = 'portal' or (select private.my_role()) in ('Owner', 'Admin') or array[tool] <@ (select private.my_tools())));
create policy records_delete on public.records for delete to authenticated
  using ((select private.my_role()) in ('Owner', 'Admin', 'Editor')
     and (user_email = (select private.my_email()) or (select private.my_role()) = 'Owner'));

-- ----------------------------------------------------------------- shared
-- team data a tool reads after sign-in (kept off the public website)
create table public.shared (
  tool       text not null,
  key        text not null,
  value      jsonb not null,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  primary key (tool, key),
  constraint shared_size check (octet_length(value::text) <= 8000000)
);

create or replace function private.shared_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_by := private.my_email();
  new.updated_at := now();
  return new;
end $$;
create trigger shared_stamp before insert or update on public.shared
  for each row execute function private.shared_stamp();

alter table public.shared enable row level security;
create policy shared_read on public.shared for select to authenticated
  using ((select private.my_role()) is not null
     and ((select private.my_role()) in ('Owner', 'Admin') or array[tool] <@ (select private.my_tools())));
create policy shared_insert on public.shared for insert to authenticated
  with check ((select private.my_role()) in ('Owner', 'Admin'));
create policy shared_update on public.shared for update to authenticated
  using ((select private.my_role()) in ('Owner', 'Admin')) with check ((select private.my_role()) in ('Owner', 'Admin'));
create policy shared_delete on public.shared for delete to authenticated
  using ((select private.my_role()) in ('Owner', 'Admin'));

-- ----------------------------------------------------------------- grants
revoke all on public.members, public.activity, public.records, public.shared from anon, public;
grant select, insert, update, delete on public.members, public.records, public.shared to authenticated;
grant select, insert on public.activity to authenticated;
revoke update, delete, truncate on public.activity from authenticated;
revoke truncate, references, trigger on public.members, public.records, public.shared from authenticated;

revoke execute on all functions in schema private from public, anon;
grant execute on function private.my_email(), private.my_role(), private.my_tools() to authenticated;

-- the owner: one row added by hand in the live database (email kept out of this public repo)
-- insert into public.members (email, name, role, tools) values ('<owner email>', 'Jimy', 'Owner', '{}');

-- 005 · archive_and_flags — NOT applied yet (needs the owner's go-ahead)
-- 1. statements also keeps Banque Misr statements (RRN Check, tool rrn-check),
--    and remembers when the Owner/Admin portal copied each one to the
--    yearly Google Drive archive (a sheet per month, a tab per bank+channel).
-- 2. flags: every Kashier flag ever uploaded (RRN Check for Banque Misr,
--    NBE Reconciliation's NOT_MATCHED), one row per channel + flag key.
--    A new upload adds only new flags; a flag keeps its status and notes.
-- 3. Nothing settled stays in the database (owner's rule, 2026-12-11): once a
--    statement, or a flag that is closed, is copied to the Drive archive,
--    the Owner/Admin portal deletes it here. Open flags stay until closed.
-- Who can do what (same as statements):
--   read   : Owner, Admin, and anyone who has the tool
--   save   : Owner, Admin, Editor with the tool (Viewers only read)
--   delete : Owner; Admin only rows already copied to the archive
-- Safe to run again.

-- ---------------------------------------------------------------- statements
alter table public.statements drop constraint if exists statements_tool_ok;
alter table public.statements add constraint statements_tool_ok check (tool in ('nbe-online', 'rrn-check'));
alter table public.statements add column if not exists archived_at timestamptz;
alter table public.statements add column if not exists archive_id  text not null default '';

-- a saved statement that changes must be copied to the archive again
create or replace function private.statements_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated' then
    new.saved_by := private.my_email();
  end if;
  if tg_op = 'INSERT' or new.sig is distinct from old.sig or new.rows_n is distinct from old.rows_n then
    new.saved_at := now();
    if tg_op = 'UPDATE' and new.archived_at is not distinct from old.archived_at then new.archived_at := null; end if;
  else
    new.saved_by := old.saved_by; new.saved_at := old.saved_at;   -- marking it archived keeps who saved it
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- flags
create table if not exists public.flags (
  tool        text not null,                 -- rrn-check | nbe-online
  channel     text not null,                 -- online | pos
  fkey        text not null,                 -- transaction ID, else RRN, else a row fingerprint
  fdate       date,                          -- the flag's transaction date
  amount      numeric(14, 2),
  merchant    text not null default '',
  row         jsonb not null default '{}',   -- the flag as uploaded (small)
  status      text not null default 'open',  -- open | found | missing | wrong_tx | settled | closed
  result      jsonb not null default '{}',   -- what the last check found (statement date, how, corrected tx…)
  note        text not null default '',
  first_seen  timestamptz not null default now(),
  checked_at  timestamptz,
  archived_at timestamptz,                   -- when the portal copied it to the year's Flags sheet
  archive_id  text not null default '',
  updated_by  text not null default '',
  updated_at  timestamptz not null default now(),
  primary key (tool, channel, fkey),
  constraint flags_tool_ok    check (tool in ('nbe-online', 'rrn-check')),
  constraint flags_channel_ok check (channel in ('online', 'pos')),
  constraint flags_status_ok  check (status in ('open', 'found', 'missing', 'wrong_tx', 'settled', 'closed')),
  constraint flags_key_len    check (char_length(fkey) between 1 and 200),
  constraint flags_row_size   check (octet_length(row::text) <= 8000 and octet_length(result::text) <= 8000)
);
create index if not exists flags_updated on public.flags (updated_at);

create or replace function private.flags_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated' then
    new.updated_by := private.my_email();
  end if;
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.first_seen := old.first_seen;
    -- a flag that changes must be copied to the archive again
    if (new.status, new.result, new.note, new.row) is distinct from (old.status, old.result, old.note, old.row)
       and new.archived_at is not distinct from old.archived_at then new.archived_at := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists flags_stamp on public.flags;
create trigger flags_stamp before insert or update on public.flags
  for each row execute function private.flags_stamp();

alter table public.flags enable row level security;
drop policy if exists flags_read   on public.flags;
drop policy if exists flags_insert on public.flags;
drop policy if exists flags_update on public.flags;
drop policy if exists flags_delete on public.flags;
create policy flags_read on public.flags for select to authenticated
  using ((select private.my_role()) in ('Owner', 'Admin')
      or ((select private.my_role()) is not null and array[tool] <@ (select private.my_tools())));
create policy flags_insert on public.flags for insert to authenticated
  with check ((select private.my_role()) in ('Owner', 'Admin')
      or ((select private.my_role()) = 'Editor' and array[tool] <@ (select private.my_tools())));
create policy flags_update on public.flags for update to authenticated
  using ((select private.my_role()) in ('Owner', 'Admin')
      or ((select private.my_role()) = 'Editor' and array[tool] <@ (select private.my_tools())))
  with check ((select private.my_role()) in ('Owner', 'Admin')
      or ((select private.my_role()) = 'Editor' and array[tool] <@ (select private.my_tools())));
create policy flags_delete on public.flags for delete to authenticated
  using ((select private.my_role()) = 'Owner' or ((select private.my_role()) = 'Admin' and archived_at is not null));

drop policy if exists statements_delete on public.statements;
create policy statements_delete on public.statements for delete to authenticated
  using ((select private.my_role()) = 'Owner' or ((select private.my_role()) = 'Admin' and archived_at is not null));

revoke all on public.flags from anon, public;
grant select, insert, update, delete on public.flags to authenticated;
revoke execute on function private.flags_stamp() from public, anon;

-- 004 · statements — applied to kashier-finops on 2026-12-11 (migration 20261211184900)
-- Keeps every merchant statement loaded from the Merchant Statement Processor
-- sheet, one per channel and statement date, so NBE Reconciliation can pick
-- an older date (the sheet only holds the latest run).
-- The rows are stored gzip-compressed (base64) by the browser: about 0.9 MB
-- for a 23,000-row POS day, so the free plan's 500 MB holds well over a year.
-- Who can do what:
--   read   : Owner, Admin, and anyone who has the tool (nbe-online)
--   save   : Owner, Admin, Editor with the tool (Viewers only read)
--   replace: same as save (a re-run of the same date replaces it)
--   delete : Owner only
-- Safe to run again.

create table if not exists public.statements (
  tool        text not null default 'nbe-online',
  channel     text not null,                 -- online | pos
  sdate       date not null,                 -- statement date from the sheet
  rows_n      int  not null default 0,       -- data rows (header not counted)
  net_cents   bigint,                        -- sum of Trans. Net Value, for the tie-out
  sig         text not null default '',      -- fingerprint of the rows
  body        text not null,                 -- gzip + base64 of the rows as JSON
  source      text not null default '',      -- e.g. "Merchant Statement Processor · POS"
  saved_by    text not null default '',
  saved_at    timestamptz not null default now(),
  primary key (tool, channel, sdate),
  constraint statements_channel_ok check (channel in ('online', 'pos')),
  constraint statements_tool_ok    check (tool = 'nbe-online'),
  constraint statements_body_size  check (octet_length(body) <= 8 * 1024 * 1024)
);

create or replace function private.statements_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated' then
    new.saved_by := private.my_email();
  end if;
  new.saved_at := now();
  return new;
end $$;
drop trigger if exists statements_stamp on public.statements;
create trigger statements_stamp before insert or update on public.statements
  for each row execute function private.statements_stamp();

alter table public.statements enable row level security;

drop policy if exists statements_read   on public.statements;
drop policy if exists statements_insert on public.statements;
drop policy if exists statements_update on public.statements;
drop policy if exists statements_delete on public.statements;
create policy statements_read on public.statements for select to authenticated
  using ((select private.my_role()) in ('Owner', 'Admin')
      or ((select private.my_role()) is not null and array[tool] <@ (select private.my_tools())));
create policy statements_insert on public.statements for insert to authenticated
  with check ((select private.my_role()) in ('Owner', 'Admin')
      or ((select private.my_role()) = 'Editor' and array[tool] <@ (select private.my_tools())));
create policy statements_update on public.statements for update to authenticated
  using ((select private.my_role()) in ('Owner', 'Admin')
      or ((select private.my_role()) = 'Editor' and array[tool] <@ (select private.my_tools())))
  with check ((select private.my_role()) in ('Owner', 'Admin')
      or ((select private.my_role()) = 'Editor' and array[tool] <@ (select private.my_tools())));
create policy statements_delete on public.statements for delete to authenticated
  using ((select private.my_role()) = 'Owner');

revoke all on public.statements from anon, public;
grant select, insert, update, delete on public.statements to authenticated;
revoke execute on function private.statements_stamp() from public, anon;

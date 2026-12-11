-- 003 · add_people_permission — applied to kashier-finops on 2026-12-11 (migration 20261211184853)
-- The Owner can let an Admin or Editor add people ("can add people").
-- Rules for someone who has it (and is not the Owner):
--   1. They see the whole Access list.
--   2. They add or change people up to their own level only:
--      an Admin gives Admin, Editor or Viewer; an Editor gives Editor or Viewer.
--   3. An Editor gives only tools they have themselves (Admins have all tools).
--   4. They can stop people (Disabled) below the Owner, but never the Owner,
--      never someone above their level, and never their own row.
--   5. Only the Owner turns "can add people" on or off, and only the Owner deletes.
-- Without it nothing changes: only the Owner adds or changes people.
-- Safe to run again.

alter table public.members add column if not exists can_add boolean not null default false;

-- level of a role: Owner 4 · Admin 3 · Editor 2 · Viewer 1 · Disabled 0
create or replace function private.role_level(r text)
returns int language sql immutable set search_path = '' as $$
  select case r when 'Owner' then 4 when 'Admin' then 3 when 'Editor' then 2 when 'Viewer' then 1 else 0 end
$$;

-- true for the Owner, and for an active Admin or Editor the Owner allowed to add people
create or replace function private.can_manage()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select m.role = 'Owner' or (m.role in ('Admin', 'Editor') and m.can_add)
                     from public.members m
                    where private.my_email() <> '' and m.email = private.my_email() and m.role <> 'Disabled'), false)
$$;

-- the checks a policy cannot do (old row vs new row, levels, tools)
create or replace function private.members_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  my_role text := private.my_role();
  my_lvl  int  := private.role_level(private.my_role());
  my_tls  text[] := private.my_tools();
begin
  -- the database itself (SQL editor, service role) and the Owner are not limited here
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' or my_role = 'Owner' then
    return new;
  end if;
  if new.can_add is distinct from (case when tg_op = 'UPDATE' then old.can_add else false end) then
    raise exception 'Only the Owner can give or remove "can add people"' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if old.email = private.my_email() then
      raise exception 'You cannot change your own access' using errcode = '42501';
    end if;
    if private.role_level(old.role) > my_lvl or old.role = 'Owner' then
      raise exception 'You cannot change someone above your level' using errcode = '42501';
    end if;
  end if;
  if new.role = 'Owner' or private.role_level(new.role) > my_lvl then
    raise exception 'You can give at most the % role', my_role using errcode = '42501';
  end if;
  if my_role <> 'Admin' and not (new.tools <@ my_tls) then
    raise exception 'You can only give tools you have yourself' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists members_guard on public.members;
create trigger members_guard before insert or update on public.members
  for each row execute function private.members_guard();

drop policy if exists members_read   on public.members;
drop policy if exists members_insert on public.members;
drop policy if exists members_update on public.members;
create policy members_read   on public.members for select to authenticated
  using (email = (select private.my_email()) or (select private.can_manage()));
create policy members_insert on public.members for insert to authenticated
  with check ((select private.can_manage()));
create policy members_update on public.members for update to authenticated
  using ((select private.can_manage())) with check ((select private.can_manage()));
-- members_delete stays Owner only (from 001)

revoke execute on function private.role_level(text), private.can_manage(), private.members_guard() from public, anon;
grant execute on function private.can_manage(), private.role_level(text) to authenticated;

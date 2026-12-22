-- 007 · write_rate_limit — NOT applied yet (needs the owner's go-ahead)
-- At most 600 writes a minute for one signed-in person (the busiest minute
-- seen on the live site is 26). Past that the API answers 429 until the
-- minute ends, so a stolen session or a runaway page cannot flood the database.
-- Reads are not counted: PostgREST runs them in a read-only transaction.
-- Sign-in has its own limits in Supabase Auth.
--
-- Turn it off at any time (nothing else depends on it):
--   alter role authenticator reset pgrst.db_pre_request;
--   notify pgrst, 'reload config';
-- Safe to run again.

create unlogged table if not exists private.write_rate (
  who    uuid not null,
  minute timestamptz not null,
  n      int not null default 1,
  primary key (who, minute)
);
alter table private.write_rate enable row level security;
revoke all on private.write_rate from public, anon, authenticated;

-- in public because the API must be able to call it for every request
create or replace function public.check_request()
returns void language plpgsql security definer set search_path = '' as $$
declare
  verb text := current_setting('request.method', true);
  me   uuid := auth.uid();
  k    int;
begin
  if verb is null or verb in ('GET', 'HEAD', 'OPTIONS') or me is null then return; end if;   -- not signed in: every table is closed anyway
  insert into private.write_rate as w (who, minute) values (me, date_trunc('minute', now()))
    on conflict (who, minute) do update set n = w.n + 1
    returning w.n into k;
  if k = 1 then delete from private.write_rate where who = me and minute < now() - interval '10 minutes'; end if;
  if k > 600 then
    raise sqlstate 'PGRST' using
      message = json_build_object('code', 'KFO429', 'message', 'Too many requests. Wait a minute.')::text,
      detail  = json_build_object('status', 429, 'headers', json_build_object('Retry-After', '60'))::text;
  end if;
end $$;
revoke execute on function public.check_request() from public;
grant execute on function public.check_request() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.check_request';
notify pgrst, 'reload config';

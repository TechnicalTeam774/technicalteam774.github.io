-- rls_tests.sql — checks every Row Level Security rule as each kind of person.
-- Run it in the Supabase SQL editor (or with execute_sql) after any database change.
--
-- It ALWAYS ends with an error on purpose: the error carries the report and
-- makes Postgres undo everything the test added. Nothing is ever kept.
--   "RLS TESTS PASSED: n checks"            → all good
--   "RLS TESTS FAILED: x of n · <names>"    → the names say which rule broke
-- Test people use the reserved domain rls.test; no real data is read.

do $rls$
declare
  pass int := 0; total int := 0; bad text := '';
  n int; r text;
  people text[] := array['o@rls.test', 'a@rls.test', 'e@rls.test', 'v@rls.test', 'x@rls.test'];
begin
  -- ------------------------------------------------------------ setup (as the database owner)
  insert into public.members (email, name, role, tools) values
    ('o@rls.test', 'Owner T', 'Owner', '{}'),
    ('a@rls.test', 'Admin T', 'Admin', '{}'),
    ('e@rls.test', 'Editor T', 'Editor', '{axispay}'),
    ('v@rls.test', 'Viewer T', 'Viewer', '{axispay}'),
    ('x@rls.test', 'Off T', 'Disabled', '{axispay}');
  insert into public.activity (id, user_email, tool, action) values
    ('rlsT-1', 'o@rls.test', 'recondesk', 't'), ('rlsT-2', 'o@rls.test', 'axispay', 't'), ('rlsT-3', 'e@rls.test', 'midlink', 't');
  insert into public.records (user_email, key, tool, value) values
    ('o@rls.test', 'rd.cases', 'recondesk', '[]'), ('e@rls.test', 'axispay.x', 'axispay', '1');
  insert into public.shared (tool, key, value) values ('axispay', 'rlsT', '{}'), ('recondesk', 'rlsT', '{}');

  -- ------------------------------------------------------------ helpers
  -- act(email, provider): become a signed-in person; act(null) = not signed in
  create temp table if not exists rls_ok (name text, ok boolean) on commit drop;
  grant all on rls_ok to authenticated, anon;

  -- ============================================================ EDITOR (axispay)
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'e@rls.test', 'app_metadata', json_build_object('provider', 'google', 'providers', json_build_array('google')))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.members where email like '%@rls.test';
  insert into rls_ok values ('editor reads only their own member row', n = 1);
  begin insert into public.members (email, role) values ('new@rls.test', 'Editor'); insert into rls_ok values ('editor cannot add a member', false);
  exception when insufficient_privilege then insert into rls_ok values ('editor cannot add a member', true); end;
  update public.members set role = 'Owner' where email = 'e@rls.test'; get diagnostics n = row_count;
  insert into rls_ok values ('editor cannot raise their own role', n = 0);
  insert into public.activity (id, user_email, tool, action) values ('rlsT-e1', 'o@rls.test', 'axispay', 't');
  select user_email into r from public.activity where id = 'rlsT-e1';
  insert into rls_ok values ('editor log lines are filed under their own email', r = 'e@rls.test');
  select count(*) into n from public.activity where id like 'rlsT-%';
  insert into rls_ok values ('editor sees own lines + their tools only (3)', n = 3);   -- rlsT-2 (axispay), rlsT-3 (own), rlsT-e1 (own)
  begin update public.activity set action = 'x' where id = 'rlsT-e1'; insert into rls_ok values ('the log cannot be edited', false);
  exception when insufficient_privilege then insert into rls_ok values ('the log cannot be edited', true); end;
  begin delete from public.activity where id = 'rlsT-e1'; insert into rls_ok values ('the log cannot be deleted', false);
  exception when insufficient_privilege then insert into rls_ok values ('the log cannot be deleted', true); end;
  insert into public.records (user_email, key, tool, value) values ('o@rls.test', 'axispay.y', 'axispay', '2');
  select user_email into r from public.records where key = 'axispay.y';
  insert into rls_ok values ('editor saves data for their tool, under their own email', r = 'e@rls.test');
  begin insert into public.records (user_email, key, tool, value) values ('e@rls.test', 'rd.z', 'recondesk', '1'); insert into rls_ok values ('editor cannot save data for a tool they do not have', false);
  exception when insufficient_privilege then insert into rls_ok values ('editor cannot save data for a tool they do not have', true); end;
  select count(*) into n from public.records where user_email like '%@rls.test';
  insert into rls_ok values ('editor reads only their own records', n = 2);
  select count(*) into n from public.shared where key = 'rlsT';
  insert into rls_ok values ('editor reads shared data of their tools only', n = 1);
  begin insert into public.shared (tool, key, value) values ('axispay', 'rlsT2', '{}'); insert into rls_ok values ('editor cannot write shared data', false);
  exception when insufficient_privilege then insert into rls_ok values ('editor cannot write shared data', true); end;
  execute 'reset role';

  -- ============================================================ VIEWER (axispay)
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'v@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  begin insert into public.records (user_email, key, tool, value) values ('v@rls.test', 'axispay.v', 'axispay', '1'); insert into rls_ok values ('viewer cannot save tool data', false);
  exception when insufficient_privilege then insert into rls_ok values ('viewer cannot save tool data', true); end;
  insert into public.activity (id, tool, action) values ('rlsT-v1', 'portal', 't');
  insert into rls_ok values ('viewer can add log lines (sign-in, views)', true);
  execute 'reset role';

  -- ============================================================ DISABLED
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'x@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.members where email = 'x@rls.test';
  insert into rls_ok values ('a stopped person still reads their own row (to be told why)', n = 1);
  select count(*) into n from public.activity where id like 'rlsT-%';
  insert into rls_ok values ('a stopped person reads no log', n = 0);
  begin insert into public.activity (id, tool, action) values ('rlsT-x1', 'portal', 't'); insert into rls_ok values ('a stopped person cannot write the log', false);
  exception when insufficient_privilege then insert into rls_ok values ('a stopped person cannot write the log', true); end;
  execute 'reset role';

  -- ============================================================ NOT GOOGLE (same email, email+password provider)
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'o@rls.test', 'app_metadata', json_build_object('provider', 'email'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.members where email like '%@rls.test';
  insert into rls_ok values ('a non-Google session gets nothing, even with the owner''s email', n = 0);
  execute 'reset role';

  -- ============================================================ NOT SIGNED IN
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin select count(*) into n from public.members; insert into rls_ok values ('not signed in: members closed', false);
  exception when insufficient_privilege then insert into rls_ok values ('not signed in: members closed', true); end;
  begin select count(*) into n from public.records; insert into rls_ok values ('not signed in: records closed', false);
  exception when insufficient_privilege then insert into rls_ok values ('not signed in: records closed', true); end;
  execute 'reset role';

  -- ============================================================ ADMIN
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'a@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.activity where id like 'rlsT-%';
  insert into rls_ok values ('admin reads the whole log', n >= 5);
  select count(*) into n from public.members where email like '%@rls.test';
  insert into rls_ok values ('admin reads only their own member row', n = 1);
  select count(*) into n from public.records where user_email like '%@rls.test';
  insert into rls_ok values ('admin reads only their own records', n = 0);
  insert into public.records (user_email, key, tool, value) values ('a@rls.test', 'rd.a', 'recondesk', '1');
  insert into rls_ok values ('admin saves data for any tool', true);
  insert into public.shared (tool, key, value) values ('axispay', 'rlsT-a', '{}');
  insert into rls_ok values ('admin writes shared data', true);
  execute 'reset role';

  -- ============================================================ OWNER
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'o@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.members where email like '%@rls.test';
  insert into rls_ok values ('owner reads every member', n = 5);
  insert into public.members (email, role, tools) values ('new@rls.test', 'Editor', '{midlink}');
  update public.members set role = 'Disabled' where email = 'new@rls.test'; get diagnostics n = row_count;
  insert into rls_ok values ('owner adds and stops a member', n = 1);
  insert into public.activity (id, user_email, tool, action) values ('rlsT-o1', 'e@rls.test', 'axispay', 'moved in');
  select user_email into r from public.activity where id = 'rlsT-o1';
  insert into rls_ok values ('owner can file a moved-in line under its person', r = 'e@rls.test');
  insert into public.activity (id, user_email, tool, action) values ('rlsT-o1', 'e@rls.test', 'axispay', 'again') on conflict (id) do nothing;
  select count(*) into n from public.activity where id = 'rlsT-o1';
  insert into rls_ok values ('a line sent twice is kept once', n = 1);
  select count(*) into n from public.records where user_email like '%@rls.test';
  insert into rls_ok values ('owner reads everyone''s records (backup copy)', n >= 3);
  execute 'reset role';

  -- ------------------------------------------------------------ report (and undo everything)
  select count(*), count(*) filter (where ok), coalesce(string_agg(name, ' · ') filter (where not ok), '') into total, pass, bad from rls_ok;
  if bad = '' then raise exception 'RLS TESTS PASSED: % checks (everything rolled back)', total;
  else raise exception 'RLS TESTS FAILED: % of % · %', total - pass, total, bad; end if;
end
$rls$;

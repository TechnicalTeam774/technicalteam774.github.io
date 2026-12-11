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
  -- 003 · people the Owner allowed to add people
  insert into public.members (email, name, role, tools, can_add) values
    ('ad@rls.test', 'Admin Adds', 'Admin', '{}', true),
    ('ed@rls.test', 'Editor Adds', 'Editor', '{axispay,midlink}', true);
  -- 004 · people with NBE Reconciliation
  insert into public.members (email, name, role, tools) values
    ('nb@rls.test', 'NBE Editor', 'Editor', '{nbe-online}'),
    ('nv@rls.test', 'NBE Viewer', 'Viewer', '{nbe-online}');
  insert into public.statements (channel, sdate, rows_n, body) values ('pos', '1999-12-08', 1, 'x');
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
  insert into rls_ok values ('owner reads every member', n = 9);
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

  -- ============================================================ EDITOR WHO CAN ADD PEOPLE (003)
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'ed@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.members where email like '%@rls.test';
  insert into rls_ok values ('can-add editor sees the whole list', n >= 9);
  insert into public.members (email, role, tools) values ('n1@rls.test', 'Viewer', '{axispay}');
  insert into rls_ok values ('can-add editor adds a viewer with their own tool', true);
  begin insert into public.members (email, role, tools) values ('n2@rls.test', 'Admin', '{}'); insert into rls_ok values ('can-add editor cannot give Admin', false);
  exception when insufficient_privilege then insert into rls_ok values ('can-add editor cannot give Admin', true); end;
  begin insert into public.members (email, role, tools) values ('n3@rls.test', 'Editor', '{recondesk}'); insert into rls_ok values ('can-add editor cannot give a tool they do not have', false);
  exception when insufficient_privilege then insert into rls_ok values ('can-add editor cannot give a tool they do not have', true); end;
  begin insert into public.members (email, role, tools, can_add) values ('n4@rls.test', 'Editor', '{axispay}', true); insert into rls_ok values ('can-add editor cannot pass on "can add people"', false);
  exception when insufficient_privilege then insert into rls_ok values ('can-add editor cannot pass on "can add people"', true); end;
  begin update public.members set role = 'Disabled' where email = 'o@rls.test'; insert into rls_ok values ('can-add editor cannot stop the Owner', false);
  exception when insufficient_privilege then insert into rls_ok values ('can-add editor cannot stop the Owner', true); end;
  begin update public.members set role = 'Disabled' where email = 'a@rls.test'; insert into rls_ok values ('can-add editor cannot change an Admin', false);
  exception when insufficient_privilege then insert into rls_ok values ('can-add editor cannot change an Admin', true); end;
  begin update public.members set tools = '{axispay,midlink,recondesk}' where email = 'ed@rls.test'; insert into rls_ok values ('can-add editor cannot change their own access', false);
  exception when insufficient_privilege then insert into rls_ok values ('can-add editor cannot change their own access', true); end;
  update public.members set role = 'Disabled' where email = 'v@rls.test'; get diagnostics n = row_count;
  insert into rls_ok values ('can-add editor stops a viewer', n = 1);
  begin delete from public.members where email = 'n1@rls.test'; get diagnostics n = row_count; insert into rls_ok values ('can-add editor cannot delete', n = 0);
  exception when insufficient_privilege then insert into rls_ok values ('can-add editor cannot delete', true); end;
  execute 'reset role';

  -- ============================================================ ADMIN WHO CAN ADD PEOPLE (003)
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'ad@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  insert into public.members (email, role, tools) values ('n5@rls.test', 'Admin', '{}');
  insert into rls_ok values ('can-add admin adds an Admin', true);
  begin insert into public.members (email, role) values ('n6@rls.test', 'Owner'); insert into rls_ok values ('can-add admin cannot make an Owner', false);
  exception when insufficient_privilege then insert into rls_ok values ('can-add admin cannot make an Owner', true); end;
  begin update public.members set can_add = true where email = 'e@rls.test'; insert into rls_ok values ('only the Owner gives "can add people"', false);
  exception when insufficient_privilege then insert into rls_ok values ('only the Owner gives "can add people"', true); end;
  execute 'reset role';

  -- the Owner switches it off → the editor is back to normal
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'o@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  update public.members set can_add = false where email = 'ed@rls.test'; get diagnostics n = row_count;
  insert into rls_ok values ('the Owner removes "can add people"', n = 1);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'ed@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.members where email like '%@rls.test';
  insert into rls_ok values ('after the Owner removes it, the editor sees only their own row', n = 1);
  begin insert into public.members (email, role) values ('n7@rls.test', 'Viewer'); insert into rls_ok values ('after the Owner removes it, the editor cannot add', false);
  exception when insufficient_privilege then insert into rls_ok values ('after the Owner removes it, the editor cannot add', true); end;
  execute 'reset role';

  -- ============================================================ STATEMENTS (004)
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'nb@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.statements where sdate < '2000-01-01';
  insert into rls_ok values ('NBE editor reads saved statements', n = 1);
  insert into public.statements (channel, sdate, rows_n, body, saved_by) values ('pos', '1999-12-09', 2, 'y', 'o@rls.test');
  select saved_by into r from public.statements where sdate = '1999-12-09';
  insert into rls_ok values ('NBE editor saves a statement, under their own email', r = 'nb@rls.test');
  update public.statements set body = 'z' where sdate = '1999-12-09'; get diagnostics n = row_count;
  insert into rls_ok values ('NBE editor replaces a re-run of the same date', n = 1);
  delete from public.statements where sdate = '1999-12-09'; get diagnostics n = row_count;
  insert into rls_ok values ('NBE editor cannot delete a statement', n = 0);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'nv@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.statements where sdate < '2000-01-01';
  insert into rls_ok values ('NBE viewer reads saved statements', n = 2);
  begin insert into public.statements (channel, sdate, body) values ('pos', '1999-12-10', 'v'); insert into rls_ok values ('NBE viewer cannot save a statement', false);
  exception when insufficient_privilege then insert into rls_ok values ('NBE viewer cannot save a statement', true); end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'e@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.statements where sdate < '2000-01-01';
  insert into rls_ok values ('someone without NBE reads no statements', n = 0);
  begin insert into public.statements (channel, sdate, body) values ('pos', '1999-12-11', 'e'); insert into rls_ok values ('someone without NBE cannot save a statement', false);
  exception when insufficient_privilege then insert into rls_ok values ('someone without NBE cannot save a statement', true); end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin select count(*) into n from public.statements; insert into rls_ok values ('not signed in: statements closed', false);
  exception when insufficient_privilege then insert into rls_ok values ('not signed in: statements closed', true); end;
  execute 'reset role';

  -- ============================================================ FLAGS + ARCHIVE (005)
  insert into public.flags (tool, channel, fkey, status) values ('rrn-check', 'pos', 'rlsT-f1', 'open'), ('nbe-online', 'pos', 'rlsT-f2', 'open');
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'nb@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.flags where fkey like 'rlsT-%';
  insert into rls_ok values ('NBE editor reads only NBE flags', n = 1);
  insert into public.flags (tool, channel, fkey) values ('nbe-online', 'online', 'rlsT-f3');
  select updated_by into r from public.flags where fkey = 'rlsT-f3';
  insert into rls_ok values ('NBE editor adds an NBE flag, under their own email', r = 'nb@rls.test');
  begin insert into public.flags (tool, channel, fkey) values ('rrn-check', 'pos', 'rlsT-f4'); insert into rls_ok values ('NBE editor cannot add a Banque Misr flag', false);
  exception when insufficient_privilege then insert into rls_ok values ('NBE editor cannot add a Banque Misr flag', true); end;
  begin insert into public.statements (tool, channel, sdate, body) values ('rrn-check', 'pos', '1999-12-12', 'b'); insert into rls_ok values ('NBE editor cannot save a Banque Misr statement', false);
  exception when insufficient_privilege then insert into rls_ok values ('NBE editor cannot save a Banque Misr statement', true); end;
  delete from public.flags where fkey = 'rlsT-f2'; get diagnostics n = row_count;
  insert into rls_ok values ('NBE editor cannot delete a flag', n = 0);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'nv@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  begin update public.flags set status = 'closed' where fkey = 'rlsT-f2'; get diagnostics n = row_count; insert into rls_ok values ('NBE viewer cannot change a flag', n = 0);
  exception when insufficient_privilege then insert into rls_ok values ('NBE viewer cannot change a flag', true); end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'a@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.flags where fkey like 'rlsT-%';
  insert into rls_ok values ('admin reads every flag', n = 3);
  insert into public.statements (tool, channel, sdate, rows_n, sig, body) values ('rrn-check', 'online', '1999-12-12', 3, 's1', 'b');
  update public.statements set archived_at = now(), archive_id = 'sheet1' where sdate = '1999-12-12'; get diagnostics n = row_count;
  insert into rls_ok values ('admin saves a Banque Misr statement and marks it archived', n = 1);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'ad@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  update public.statements set sig = 's2', rows_n = 4, body = 'b2' where sdate = '1999-12-12';
  execute 'reset role';
  select (archived_at is null) into r from public.statements where sdate = '1999-12-12';
  insert into rls_ok values ('a re-saved statement goes back to the archive queue', r = 'true');
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'email', 'a@rls.test', 'app_metadata', json_build_object('provider', 'google'))::text, true);
  execute 'set local role authenticated';
  delete from public.statements where sdate = '1999-12-12'; get diagnostics n = row_count;
  insert into rls_ok values ('admin cannot delete a statement not yet archived', n = 0);
  update public.statements set archived_at = now() where sdate = '1999-12-12';
  delete from public.statements where sdate = '1999-12-12'; get diagnostics n = row_count;
  insert into rls_ok values ('admin deletes a statement once archived', n = 1);
  update public.flags set archived_at = now() where fkey = 'rlsT-f1';
  update public.flags set status = 'found' where fkey = 'rlsT-f1';
  select (archived_at is null) into r from public.flags where fkey = 'rlsT-f1';
  insert into rls_ok values ('a changed flag goes back to the archive queue', r = 'true');
  delete from public.flags where fkey = 'rlsT-f1'; get diagnostics n = row_count;
  insert into rls_ok values ('admin cannot delete a flag not yet archived', n = 0);
  update public.flags set archived_at = now() where fkey = 'rlsT-f1';
  delete from public.flags where fkey = 'rlsT-f1'; get diagnostics n = row_count;
  insert into rls_ok values ('admin deletes a flag once archived', n = 1);
  execute 'reset role';

  -- ------------------------------------------------------------ report (and undo everything)
  select count(*), count(*) filter (where ok), coalesce(string_agg(name, ' · ') filter (where not ok), '') into total, pass, bad from rls_ok;
  if bad = '' then raise exception 'RLS TESTS PASSED: % checks (everything rolled back)', total;
  else raise exception 'RLS TESTS FAILED: % of % · %', total - pass, total, bad; end if;
end
$rls$;

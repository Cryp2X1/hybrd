-- LOCAL TESTING ONLY. Owner Audience Insights: audience_presence privacy (RLS, no API grants), audience_touch (own row,
-- ISO code validation), and admin_audience_insights (owner-only aggregates: countries, age, gender, activities per day).
\set ON_ERROR_STOP 1
set client_min_messages = notice;
reset role;
create schema if not exists t;
grant usage on schema t to authenticated, anon;
create or replace function t.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is distinct from true then raise exception 'FAIL: %', msg; end if; raise notice 'ok  %', msg; end $$;
create or replace function t.fails(sql text, pattern text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm ~ pattern then raise notice 'ok  %', msg; return; end if;
    raise exception 'FAIL: % (unexpected error: %)', msg, sqlerrm;
  end;
  raise exception 'FAIL: % (no error)', msg;
end $$;
create or replace function t.as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function t.ok(boolean, text), t.fails(text, text, text), t.as(text) to authenticated, anon;

-- O owner · M moderator · A, B, C, D members
insert into auth.users (id, email, last_sign_in_at, created_at) values
  ('1e000000-0000-0000-0000-00000000000f', 'ins.owner@hybrd.test', now(), now() - interval '60 days'),
  ('1e000000-0000-0000-0000-00000000000e', 'ins.mod@hybrd.test', now(), now() - interval '60 days'),
  ('1e000000-0000-0000-0000-00000000000a', 'ins.a@x.test', now(), now() - interval '30 days'),
  ('1e000000-0000-0000-0000-00000000000b', 'ins.b@x.test', now(), now() - interval '30 days'),
  ('1e000000-0000-0000-0000-00000000000c', 'ins.c@x.test', null, now() - interval '30 days'),
  ('1e000000-0000-0000-0000-00000000000d', 'ins.d@x.test', null, now() - interval '30 days');
insert into public.staff_members (user_id, role) values ('1e000000-0000-0000-0000-00000000000f', 'owner'), ('1e000000-0000-0000-0000-00000000000e', 'moderator');
-- A: onboarded, age 27, male, PR. B: onboarded with dob → 40, female, US. C: not onboarded (defaults age 30 / male) → Not set. D: no profile.
insert into public.profiles (id, data) values
  ('1e000000-0000-0000-0000-00000000000a', '{"onboarded": true, "age": 27, "sex": "male"}'),
  ('1e000000-0000-0000-0000-00000000000b', ('{"onboarded": true, "age": 99, "sex": "female", "dob": "' || to_char((now() at time zone 'utc')::date - interval '40 years' - interval '10 days', 'YYYY-MM-DD') || '"}')::jsonb),
  ('1e000000-0000-0000-0000-00000000000c', '{"onboarded": false, "age": 30, "sex": "male"}')
  on conflict (id) do update set data = excluded.data;
insert into public.workouts (id, user_id, day, data, deleted) values
  ('w1', '1e000000-0000-0000-0000-00000000000a', (now() at time zone 'utc')::date, '{"type": "run"}', false),
  ('w2', '1e000000-0000-0000-0000-00000000000a', (now() at time zone 'utc')::date, '{"type": "strength"}', false),
  ('w3', '1e000000-0000-0000-0000-00000000000b', (now() at time zone 'utc')::date - 2, '{"type": "hyrox"}', false),
  ('w4', '1e000000-0000-0000-0000-00000000000b', (now() at time zone 'utc')::date - 2, '{"type": "run"}', true),
  ('w5', '1e000000-0000-0000-0000-00000000000b', (now() at time zone 'utc')::date - 1, '{"type": "rest"}', false),
  ('sample-w6', '1e000000-0000-0000-0000-00000000000b', (now() at time zone 'utc')::date - 1, '{"type": "run", "source": "sample"}', false),
  ('w7', '1e000000-0000-0000-0000-00000000000c', (now() at time zone 'utc')::date - 20, '{"type": "calisthenics"}', false);

-- ===== privileges
select t.ok(not has_table_privilege('authenticated', 'public.audience_presence', 'select') and not has_table_privilege('anon', 'public.audience_presence', 'select'), 'audience_presence: no API read grants');
select t.ok((select relrowsecurity from pg_class where oid = 'public.audience_presence'::regclass), 'audience_presence: RLS enabled');
select t.ok(not has_function_privilege('anon', 'public.admin_audience_insights(integer)', 'execute') and not has_function_privilege('anon', 'public.audience_touch(text, text)', 'execute'), 'anon cannot execute insights RPCs');
select t.ok(has_function_privilege('authenticated', 'public.admin_audience_insights(integer)', 'execute'), 'authenticated may call insights RPC (owner check inside)');

set role authenticated;
select t.as('1e000000-0000-0000-0000-00000000000a');
select t.fails($$select * from public.audience_presence$$, 'permission denied', 'members cannot read audience_presence directly');
select public.audience_touch('pr', 'timezone');
select public.audience_touch('XX1', 'timezone');
select t.as('1e000000-0000-0000-0000-00000000000b');
select public.audience_touch('US', 'locale');
select t.as('1e000000-0000-0000-0000-00000000000c');
select public.audience_touch('usa', null);
select t.fails($$select public.admin_audience_insights(30)$$, 'not_staff', 'a normal member cannot read insights');
select t.as('1e000000-0000-0000-0000-00000000000e');
select t.fails($$select public.admin_audience_insights(30)$$, 'owner_only', 'a moderator cannot read insights');
select t.as('');
set role anon;
select t.fails($$select public.audience_touch('US', 'timezone')$$, 'permission denied', 'anon cannot touch presence');
reset role;
select t.ok((select country_code = 'PR' and country_source = 'timezone' from public.audience_presence where user_id = '1e000000-0000-0000-0000-00000000000a'), 'touch stores upper-cased code; junk does not overwrite it');
select t.ok((select country_code is null from public.audience_presence where user_id = '1e000000-0000-0000-0000-00000000000c'), 'invalid code stored as null (Unknown)');

set role authenticated;
select t.as('1e000000-0000-0000-0000-00000000000f');
create temp table ij as select public.admin_audience_insights(7) as j;
grant all on ij to authenticated;
select t.ok((select (j->>'days')::int = 7 from ij), 'owner: 7-day range');
select t.ok((select jsonb_array_length(j->'daily') = 7 from ij), 'owner: daily series has 7 days');
select t.ok((select (j->'totals'->>'activities')::int = 3 from ij), 'owner: 3 activities in 7 days (deleted, rest, sample skipped)');
select t.ok((select j->'countries' @> '[{"country_code": "PR", "users_count": 1}]' and j->'countries' @> '[{"country_code": "US", "users_count": 1}]' from ij), 'owner: countries PR + US');
select t.ok((select (c->>'country_code') = 'Unknown' from ij, jsonb_array_elements(j->'countries') with ordinality e(c, o) where o = jsonb_array_length(j->'countries')), 'owner: Unknown listed last');
select t.ok((select j->'age'->'buckets' @> '[{"bucket": "25–34", "count": 1}]' and j->'age'->'buckets' @> '[{"bucket": "35–44", "count": 1}]' from ij), 'owner: age buckets from profile age and dob');
select t.ok((select (j->'age'->>'known')::int = 2 from ij), 'owner: not-onboarded defaults are Not set');
select t.ok((select j->'gender' @> '[{"label": "Male", "count": 1}, {"label": "Female", "count": 1}]' from ij), 'owner: gender counts');
select t.ok((select (public.admin_audience_insights(5)->>'days')::int = 30 from ij), 'invalid range falls back to 30');
select t.ok((select (public.admin_audience_insights(30)->'totals'->>'activities')::int = 4 from ij), '30-day range includes the 20-day-old workout');
select t.ok((select not (j::text ~ 'ins\.|@|1e000000') from ij), 'aggregates contain no emails or user ids');
reset role;

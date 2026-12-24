-- =====================================================================================================================
-- OWNER AUDIENCE INSIGHTS (HYBRD Staff › Insights) — added 24 Dec 2026, LOCAL ONLY until Jose approves.
-- Safe to re-run (idempotent).
--
-- What already exists and is REUSED (nothing is duplicated):
--   • age / sex: profiles.data (the synced app profile JSON: age, sex, optional dob, onboarded)
--   • date of birth: profiles.data->>'dob', else social_private.birth_date (Friends & Stories 13+ gate)
--   • activities: public.workouts (day + data->>'type'; deleted / sample / rest-day rows are skipped)
-- What this adds:
--   • public.audience_presence — ONE row per signed-in account: a coarse country code (ISO 3166-1 alpha-2) worked out on
--     the device from its time zone / language region, plus when the account was last seen. No IP address, no GPS
--     coordinates and no time zone name are stored.
--   • public.audience_touch(country, source) — the signed-in app reports its own coarse country (own row only).
--   • public.admin_audience_insights(days) — OWNER-ONLY aggregates (counts only, never individual rows or PII).
-- =====================================================================================================================

create table if not exists public.audience_presence (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  country_code   text,
  country_source text,
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now()
);
alter table public.audience_presence drop constraint if exists audience_presence_country_chk;
alter table public.audience_presence add constraint audience_presence_country_chk check (country_code is null or country_code ~ '^[A-Z]{2}$');
alter table public.audience_presence drop constraint if exists audience_presence_source_chk;
alter table public.audience_presence add constraint audience_presence_source_chk check (country_source is null or country_source in ('timezone', 'locale'));
create index if not exists audience_presence_country_idx on public.audience_presence (country_code);
create index if not exists audience_presence_seen_idx on public.audience_presence (last_seen_at);

-- RLS on, and NO policies + NO grants: nobody can read or write the table through the API. The two SECURITY DEFINER
-- functions below are the only way in (audience_touch writes the caller's own row; admin_audience_insights returns counts).
alter table public.audience_presence enable row level security;
revoke all on public.audience_presence from public, anon, authenticated;

-- Signed-in app: remember my coarse country and that I opened HYBRD. Writes at most once every 10 minutes per account.
create or replace function public.audience_touch(p_country text default null, p_source text default null) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); cc text := upper(nullif(btrim(coalesce(p_country, '')), '')); src text := lower(nullif(btrim(coalesce(p_source, '')), ''));
begin
  if me is null then raise exception 'not_signed_in: sign in first' using errcode = 'P0001'; end if;
  if cc is not null and cc !~ '^[A-Z]{2}$' then cc := null; end if;          -- ignore junk instead of failing the app
  if cc is null or src is null or src not in ('timezone', 'locale') then src := case when cc is null then null else 'timezone' end; end if;
  insert into public.audience_presence as a (user_id, country_code, country_source)
    values (me, cc, src)
  on conflict (user_id) do update
    set country_code = coalesce(excluded.country_code, a.country_code),
        country_source = case when excluded.country_code is not null then excluded.country_source else a.country_source end,
        last_seen_at = now()
    where a.last_seen_at < now() - interval '10 minutes'
       or (excluded.country_code is not null and excluded.country_code is distinct from a.country_code);
end $$;

-- Owner-only aggregates for HYBRD Staff › Insights. p_days is one of 7, 14, 30, 90 (anything else → 30).
create or replace function public.admin_audience_insights(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  d integer := case when p_days in (7, 14, 30, 90) then p_days else 30 end;
  today date := (now() at time zone 'utc')::date;
  start_day date;
  result jsonb;
begin
  perform public.staff_require(true);   -- owners only (same check as the Code section); moderators get owner_only
  start_day := today - (d - 1);

  with members as (
    select u.id,
           u.last_sign_in_at,
           ap.country_code,
           ap.last_seen_at,
           p.data as pdata,
           sp.birth_date as social_birth
      from auth.users u
      left join public.audience_presence ap on ap.user_id = u.id
      left join public.profiles p on p.id = u.id
      left join public.social_private sp on sp.id = u.id
  ),
  ages as (
    select m.id,
           case
             when m.pdata->>'dob' ~ '^\d{4}-\d{2}-\d{2}' then extract(year from age(today, left(m.pdata->>'dob', 10)::date))::int
             when m.social_birth is not null then extract(year from age(today, m.social_birth))::int
             -- The app profile starts with default age 30 / sex 'male' before onboarding, so only trust them once onboarded.
             when m.pdata->>'onboarded' = 'true' and m.pdata->>'age' ~ '^\d{1,3}(\.\d+)?$' then floor((m.pdata->>'age')::numeric)::int
           end as age,
           case when m.pdata->>'onboarded' = 'true' then lower(nullif(btrim(m.pdata->>'sex'), '')) end as sex
      from members m
  ),
  ages2 as (
    select id, case when age between 13 and 120 then age end as age, sex from ages
  ),
  acts as (
    select w.user_id, coalesce(w.day, case when w.data->>'date' ~ '^\d{4}-\d{2}-\d{2}' then left(w.data->>'date', 10)::date end) as day,
           coalesce(nullif(w.data->>'type', ''), 'other') as type
      from public.workouts w
     where not w.deleted
       and coalesce(w.data->>'sample', 'false') <> 'true'
       and coalesce(w.data->>'source', '') <> 'sample'
       and w.id not like 'sample%'
       and coalesce(w.data->>'type', '') <> 'rest'
  ),
  acts_range as (
    select * from acts where day between start_day and today
  ),
  active as (   -- active in range = opened HYBRD, signed in, or logged an activity in the range
    select m.id from members m
     where (m.last_seen_at at time zone 'utc')::date >= start_day
        or (m.last_sign_in_at at time zone 'utc')::date >= start_day
        or exists (select 1 from acts_range a where a.user_id = m.id)
  ),
  countries as (
    select coalesce(m.country_code, 'Unknown') as code,
           count(*)::int as users_count,
           count(*) filter (where m.id in (select id from active))::int as active_users_count
      from members m
     group by 1
  ),
  days as (
    select gs::date as day from generate_series(start_day, today, interval '1 day') gs
  ),
  daily as (
    select dd.day, count(a.user_id)::int as activities_count, count(distinct a.user_id)::int as active_users_count
      from days dd left join acts_range a on a.day = dd.day
     group by dd.day
  ),
  types as (
    select a.type, count(*)::int as count, count(distinct a.user_id)::int as users_count
      from acts_range a group by a.type
  ),
  peak as (
    select day, activities_count from daily where activities_count > 0 order by activities_count desc, day desc limit 1
  )
  select jsonb_build_object(
    'days', d, 'from', start_day, 'to', today, 'generated_at', now(),
    'totals', jsonb_build_object(
      'members', (select count(*) from members),
      'active_in_range', (select count(*) from active),
      'countries', (select count(*) from countries where code <> 'Unknown'),
      'country_known', (select count(*) from members where country_code is not null),
      'activities', (select count(*) from acts_range),
      'avg_activities_per_day', round((select count(*) from acts_range)::numeric / d, 1)),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('country_code', code, 'users_count', users_count, 'active_users_count', active_users_count)
                            order by (code = 'Unknown'), users_count desc, code) from countries), '[]'::jsonb),
    'age', jsonb_build_object(
      'buckets', (select jsonb_agg(jsonb_build_object('bucket', b.bucket, 'count', (select count(*) from ages2 x where
                     case when x.age is null then 'Not set'
                          when x.age <= 17 then '13–17' when x.age <= 24 then '18–24' when x.age <= 34 then '25–34'
                          when x.age <= 44 then '35–44' when x.age <= 54 then '45–54' else '55+' end = b.bucket)) order by b.ord)
                  from (values (1, '13–17'), (2, '18–24'), (3, '25–34'), (4, '35–44'), (5, '45–54'), (6, '55+'), (7, 'Not set')) b(ord, bucket)),
      'known', (select count(*) from ages2 where age is not null),
      'average', (select round(avg(age)::numeric, 1) from ages2 where age is not null)),
    'gender', (select jsonb_agg(jsonb_build_object('label', g.label, 'count', (select count(*) from ages2 x where
                  case when x.sex is null then 'Not set' when x.sex in ('male', 'm', 'man') then 'Male'
                       when x.sex in ('female', 'f', 'woman') then 'Female' else 'Other / Prefer not to say' end = g.label)) order by g.ord)
               from (values (1, 'Male'), (2, 'Female'), (3, 'Other / Prefer not to say'), (4, 'Not set')) g(ord, label)),
    'daily', (select jsonb_agg(jsonb_build_object('day', day, 'activities_count', activities_count, 'active_users_count', active_users_count) order by day) from daily),
    'types', coalesce((select jsonb_agg(jsonb_build_object('type', type, 'count', count, 'users_count', users_count) order by count desc, type) from types), '[]'::jsonb),
    'peak_day', (select day from peak),
    'peak_count', coalesce((select activities_count from peak), 0)
  ) into result;
  return result;
end $$;

revoke all on function public.audience_touch(text, text) from public, anon;
grant execute on function public.audience_touch(text, text) to authenticated;
revoke all on function public.admin_audience_insights(integer) from public, anon;
grant execute on function public.admin_audience_insights(integer) to authenticated;

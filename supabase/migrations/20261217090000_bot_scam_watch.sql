-- =====================================================================================================================
-- BOT & SCAM WATCH (v2.1, added 17 Dec 2026 — safe to re-run; SETUP.md §20). Powers HYBRD Staff › Bot & scam watch
-- (/hybrd/admin/bots): risk signals that point staff at accounts that may be bots, spammers or scammers, a review queue
-- sorted by risk score, actions that reuse the existing decisions (warn, restrict messaging, suspend, terminate), and
-- server-side limits that slow down new accounts.
--   * A risk score is a set of SIGNALS for a person to review. It is never proof and nothing is removed automatically.
--     The only automatic step is a soft limit on friend requests / message requests for new accounts (and, if the owner
--     leaves it on, for accounts with a high open score). Real people barely notice it; mass-messaging bots hit it.
--   * Privacy: staff never see private messages here. Message text is pattern-checked inside the database ONLY for
--     message requests (a person who is not your friend messaging you before you accept), and only the category is
--     stored (contact / phone / payment / crypto / link), never the words. Accepted chats and chats between friends are
--     never checked. Owners can switch this off (botguard_settings.dm_scan = 'off'), which also deletes stored events.
--     Staff see the actual words only when a member reports them (the existing report snapshot).
--   * Removing an account = the existing terminate decision (owners only) + cancel its pending friend requests, hide its
--     unanswered message requests, sign it out everywhere, and (optional) block its email from signing up again
--     (stored as a SHA-256 hash of the normalized address). The person can still sign in to see the decision, appeal it
--     and download their data, like every termination. Reinstating or a reversed appeal removes the email block.
--   * Every staff action is written to moderation_actions (the Moderation log).
-- =====================================================================================================================

-- ---------- settings (one row; owners change it from the console) ----------
create table if not exists public.botguard_settings (
  id                            smallint primary key default 1,
  queue_threshold               smallint not null default 30,   -- score that puts an account in the review queue
  high_threshold                smallint not null default 60,   -- "High" score
  new_account_days              smallint not null default 7,    -- accounts younger than this get the new-account limits
  new_requests_per_hour         smallint not null default 5,    -- message requests (people who aren't friends)
  new_requests_per_day          smallint not null default 15,
  new_friend_requests_per_hour  smallint not null default 10,
  new_friend_requests_per_day   smallint not null default 30,
  throttle_high_risk            boolean not null default true,  -- also apply those limits to accounts with an open High score
  dm_scan                       text not null default 'requests', -- 'requests' (message requests only, categories only) | 'off'
  updated_by                    uuid references auth.users (id) on delete set null,
  updated_at                    timestamptz not null default now()
);
alter table public.botguard_settings drop constraint if exists botguard_settings_one_row;
alter table public.botguard_settings add constraint botguard_settings_one_row check (id = 1);
alter table public.botguard_settings drop constraint if exists botguard_settings_values_chk;
alter table public.botguard_settings add constraint botguard_settings_values_chk check (
  queue_threshold between 10 and 90 and high_threshold between 20 and 100 and high_threshold > queue_threshold
  and new_account_days between 0 and 60
  and new_requests_per_hour between 1 and 50 and new_requests_per_day between 1 and 200 and new_requests_per_day >= new_requests_per_hour
  and new_friend_requests_per_hour between 1 and 50 and new_friend_requests_per_day between 1 and 200 and new_friend_requests_per_day >= new_friend_requests_per_hour
  and dm_scan in ('requests', 'off'));
create index if not exists botguard_settings_updated_by_idx on public.botguard_settings (updated_by);
insert into public.botguard_settings (id) values (1) on conflict (id) do nothing;

-- ---------- the review queue: one row per account that crossed the threshold ----------
create table if not exists public.risk_flags (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  score             smallint not null default 0,
  level             text not null default 'low',
  signals           jsonb not null default '[]'::jsonb,
  status            text not null default 'open',      -- open | cleared (marked as a real person) | actioned
  first_flagged_at  timestamptz not null default now(),
  last_scored_at    timestamptz not null default now(),
  reviewed_at       timestamptz,
  reviewed_by       uuid references auth.users (id) on delete set null,
  cleared_score     smallint,                          -- score when marked as a real person (re-opens only on clearly new signals)
  decision_id       uuid references public.moderation_actions (id) on delete set null,
  reopened_at       timestamptz,
  reopen_reason     text
);
alter table public.risk_flags drop constraint if exists risk_flags_status_chk;
alter table public.risk_flags add constraint risk_flags_status_chk check (status in ('open', 'cleared', 'actioned'));
alter table public.risk_flags drop constraint if exists risk_flags_level_chk;
alter table public.risk_flags add constraint risk_flags_level_chk check (level in ('low', 'review', 'high'));
alter table public.risk_flags drop constraint if exists risk_flags_score_chk;
alter table public.risk_flags add constraint risk_flags_score_chk check (score between 0 and 100);
create index if not exists risk_flags_queue_idx on public.risk_flags (status, score desc);
create index if not exists risk_flags_reviewed_by_idx on public.risk_flags (reviewed_by);
create index if not exists risk_flags_decision_idx on public.risk_flags (decision_id);

-- Pattern hits in message requests: categories only (never the text), and who received it so we can count people.
create table if not exists public.risk_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null default 'dm_pattern',
  cats        text[] not null default '{}',
  other_id    uuid,
  created_at  timestamptz not null default now()
);
alter table public.risk_events drop constraint if exists risk_events_kind_chk;
alter table public.risk_events add constraint risk_events_kind_chk check (kind in ('dm_pattern'));
create index if not exists risk_events_user_idx on public.risk_events (user_id, created_at desc);
create index if not exists risk_events_created_idx on public.risk_events (created_at);

-- Emails of removed accounts that may not sign up again: SHA-256 of the normalized address, never the address itself.
-- No foreign key on user_id, so the block outlives the account being purged.
create table if not exists public.signup_blocks (
  email_hash  text primary key,
  user_id     uuid,
  reason      text,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists signup_blocks_user_idx on public.signup_blocks (user_id);
create index if not exists signup_blocks_created_by_idx on public.signup_blocks (created_by);

-- Well-known throwaway inbox providers (a weak signal on its own; never blocks sign-up).
create table if not exists public.disposable_email_domains (domain text primary key);
insert into public.disposable_email_domains (domain) values
  ('mailinator.com'), ('guerrillamail.com'), ('guerrillamail.net'), ('guerrillamail.org'), ('guerrillamailblock.com'), ('sharklasers.com'),
  ('grr.la'), ('pokemail.net'), ('spam4.me'), ('10minutemail.com'), ('10minutemail.net'), ('temp-mail.org'), ('temp-mail.io'),
  ('tempmail.com'), ('tempmail.net'), ('tempmailo.com'), ('tmpmail.org'), ('tmpmail.net'), ('yopmail.com'), ('yopmail.net'),
  ('trashmail.com'), ('trashmail.de'), ('getnada.com'), ('nada.email'), ('dispostable.com'), ('maildrop.cc'), ('throwawaymail.com'),
  ('fakeinbox.com'), ('mintemail.com'), ('mohmal.com'), ('emailondeck.com'), ('tempr.email'), ('discard.email'), ('mailnesia.com'),
  ('spamgourmet.com'), ('moakt.com'), ('mailcatch.com'), ('getairmail.com'), ('tempinbox.com'), ('burnermail.io'), ('mail.tm'),
  ('inboxkitten.com'), ('mailpoof.com'), ('emailfake.com'), ('minuteinbox.com'), ('mytemp.email')
on conflict (domain) do nothing;

alter table public.botguard_settings enable row level security;
alter table public.risk_flags enable row level security;
alter table public.risk_events enable row level security;
alter table public.signup_blocks enable row level security;
alter table public.disposable_email_domains enable row level security;
-- No table grants for app users at all: staff read everything through the admin_risk_* RPCs below. The staff-only
-- policies are defence in depth (and keep the "RLS enabled, no policy" advisor quiet).
revoke all on public.botguard_settings, public.risk_flags, public.risk_events, public.signup_blocks, public.disposable_email_domains from public, anon, authenticated;
drop policy if exists "botguard_settings_select_staff" on public.botguard_settings;
create policy "botguard_settings_select_staff" on public.botguard_settings for select to authenticated using ((select public.is_staff()));
drop policy if exists "risk_flags_select_staff" on public.risk_flags;
create policy "risk_flags_select_staff" on public.risk_flags for select to authenticated using ((select public.is_staff()));
drop policy if exists "risk_events_select_staff" on public.risk_events;
create policy "risk_events_select_staff" on public.risk_events for select to authenticated using ((select public.is_staff()));
drop policy if exists "signup_blocks_select_staff" on public.signup_blocks;
create policy "signup_blocks_select_staff" on public.signup_blocks for select to authenticated using ((select public.is_staff()));
drop policy if exists "disposable_email_domains_select_staff" on public.disposable_email_domains;
create policy "disposable_email_domains_select_staff" on public.disposable_email_domains for select to authenticated using ((select public.is_staff()));

-- ---------- decisions log + report reason ----------
alter table public.moderation_actions drop constraint if exists moderation_actions_action_chk;
alter table public.moderation_actions add constraint moderation_actions_action_chk check (action in
  ('dismiss', 'review', 'remove_content', 'restore_content', 'restrict_messaging', 'suspend', 'appeal_reviewing', 'appeal_upheld', 'appeal_reversed',
   'warn', 'terminate', 'lift', 'reinstate', 'verify', 'unverify', 'staff_add', 'staff_remove', 'staff_role',
   'risk_clear', 'risk_reopen', 'risk_remove', 'risk_settings'));
-- "Fake account or bot" joins the member report reasons (profiles, posts, messages, chats).
alter table public.reports drop constraint if exists reports_reason_chk;
alter table public.reports add constraint reports_reason_chk check (reason in ('spam', 'harassment', 'hate', 'sexual', 'minor', 'self_harm', 'impersonation', 'scam', 'violence', 'other',
  'fake', 'nudity', 'misinformation', 'underage'));
alter table public.message_reports drop constraint if exists message_reports_reason_chk;
alter table public.message_reports add constraint message_reports_reason_chk check (reason in ('spam', 'harassment', 'hate', 'sexual', 'minor', 'self_harm', 'impersonation', 'scam', 'violence', 'other',
  'fake', 'nudity', 'misinformation', 'underage'));

-- ---------- pure helpers ----------
-- Categories of off-platform / money patterns in a piece of text. Used on public bios and names, and on message requests.
create or replace function public.botguard_text_flags(t text) returns text[]
language sql immutable set search_path = '' as $$
  select array_remove(array[
    case when x ~ '(whats ?app|wa\.me/|telegram|\mt\.me/|snap ?chat|\msnap:|\mkik\M|signal app|wechat|\mline id|viber|discord\.gg|text me (at|on)|(dm|message|add|hit) me (on|at) (ig|insta|instagram|snap|tg|wa)|\mmy (ig|insta|snap|tg|wa)\M)' then 'contact' end,
    case when x ~ '(\+\d{1,3}[\s.-]?)?\(?\m\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\M' or x ~ '\+\d{9,15}\M' then 'phone' end,
    case when x ~ '(cash ?app|\$[a-z][a-z0-9_]{2,}|venmo|zelle|paypal|western union|moneygram|gift ?cards?|wire (me|transfer)|send (me )?(money|cash)|bank details|routing number)' then 'payment' end,
    case when x ~ '(bitcoin|\mbtc\M|usdt|ethereum|\meth\M|crypto|forex|binance|coinbase|metamask|trust ?wallet|seed phrase|investment (plan|platform|opportunity)|double your|guaranteed (profit|returns?)|passive income)'
           or coalesce(t, '') ~ '\m(bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[0-9a-fA-F]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\M' then 'crypto' end,
    case when x ~ '(https?://|www\.|\m[a-z0-9-]{2,}\.(com|net|org|io|xyz|top|click|link|ly|co|app|site|online|shop|live|info|biz|vip)(/|\M))' then 'link' end
  ], null)
  from (select lower(coalesce(t, '')) as x) s
$$;
-- Normalized email: lowercase, no +tag; Gmail also ignores dots (so a.b+x@gmail.com = ab@gmail.com).
create or replace function public.botguard_email_norm(e text) returns text
language sql immutable set search_path = '' as $$
  select case when position('@' in x) = 0 then x else
    (case when split_part(x, '@', 2) in ('gmail.com', 'googlemail.com') then replace(split_part(split_part(x, '@', 1), '+', 1), '.', '')
          else split_part(split_part(x, '@', 1), '+', 1) end)
    || '@' || (case when split_part(x, '@', 2) = 'googlemail.com' then 'gmail.com' else split_part(x, '@', 2) end) end
  from (select lower(btrim(coalesce(e, ''))) as x) s
$$;
create or replace function public.botguard_email_hash(e text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(public.botguard_email_norm(e), 'UTF8')), 'hex')
$$;
create or replace function public.botguard_sig(k text, pts integer, label text, detail text default null) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('key', k, 'points', pts, 'label', label, 'detail', detail)
$$;
create or replace function public.botguard_level(score integer) returns text
language sql stable security definer set search_path = '' as $$
  select case when score >= coalesce((select s.high_threshold from public.botguard_settings s where s.id = 1), 60) then 'high'
              when score >= coalesce((select s.queue_threshold from public.botguard_settings s where s.id = 1), 30) then 'review' else 'low' end
$$;

-- ---------- the score ----------
-- Adds up signals (positive = risk, negative = trust). Each signal carries a plain-English label and detail for the
-- reviewer. Counts only: no message text ever leaves this function.
create or replace function public.botguard_score(u uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cfg public.botguard_settings;
  sig jsonb := '[]'::jsonb;
  total integer;
  usr record; prof record;
  age_days numeric; is_new boolean; scan boolean;
  rep integer := 0; rep_other integer := 0;
  fr24 integer := 0; fr14 integer := 0; fr_acc integer := 0; fr_answered integer := 0;
  rq24 integer := 0; rq30 integer := 0; rq_dec integer := 0;
  p_contact integer := 0; p_pay integer := 0; p_crypto integer := 0; p_link integer := 0; same integer := 0;
  work integer := 0; flags text[]; stem text; dom text; n integer; hit boolean := false; prior integer := 0;
begin
  select * into cfg from public.botguard_settings s where s.id = 1;
  select x.id, x.email, x.created_at into usr from auth.users x where x.id = u;
  if usr.id is null then return jsonb_build_object('score', 0, 'level', 'low', 'signals', '[]'::jsonb, 'facts', '{}'::jsonb); end if;
  select p.username, p.display_name, p.public_bio, p.is_verified, p.friend_count, p.created_at into prof from public.social_profiles p where p.id = u;
  age_days := extract(epoch from (now() - coalesce(usr.created_at, now()))) / 86400.0;
  is_new := age_days < coalesce(cfg.new_account_days, 7);
  scan := coalesce(cfg.dm_scan, 'requests') <> 'off';

  -- 1. member reports for spam / scam / fake account / impersonation (distinct people, not dismissed, 60 days)
  select count(distinct z.reporter_id) filter (where z.bot), count(distinct z.reporter_id) filter (where not z.bot) into rep, rep_other from (
    select r.reporter_id, r.reason in ('spam', 'scam', 'fake', 'impersonation') as bot from public.reports r
     where r.target_user_id = u and r.status <> 'dismissed' and r.created_at > now() - interval '60 days'
    union all
    select r.reporter_id, r.reason in ('spam', 'scam', 'fake', 'impersonation') from public.message_reports r
     where r.target_user_id = u and r.status <> 'dismissed' and r.created_at > now() - interval '60 days') z
   where z.reporter_id is not null and z.reporter_id <> u;
  if rep > 0 then sig := sig || public.botguard_sig('reports', least(45, rep * 15), 'Reported for spam, scam or a fake account',
    rep || case when rep = 1 then ' person' else ' people' end || ' reported this account in the last 60 days'); end if;
  if rep_other >= 2 then sig := sig || public.botguard_sig('reports_other', 10, 'Other reports', rep_other || ' people reported this account for other reasons'); end if;

  -- 2. friend requests: bursts and low acceptance
  select count(*) filter (where f.created_at > now() - interval '24 hours'), count(*),
         count(*) filter (where f.status = 'accepted'),
         count(*) filter (where f.status in ('accepted', 'declined') or (f.status = 'pending' and f.created_at < now() - interval '2 days'))
    into fr24, fr14, fr_acc, fr_answered
    from public.friend_requests f where f.sender_id = u and f.created_at > now() - interval '14 days';
  if fr24 >= 20 then sig := sig || public.botguard_sig('friend_burst', 20, 'Many friend requests in 24 hours', fr24 || ' sent');
  elsif fr24 >= 10 then sig := sig || public.botguard_sig('friend_burst', 10, 'Many friend requests in 24 hours', fr24 || ' sent'); end if;
  if fr_answered >= 8 and fr_acc * 4 < fr_answered then
    sig := sig || public.botguard_sig('friend_ignored', 15, 'Most friend requests are not accepted', fr_acc || ' of ' || fr_answered || ' accepted in 14 days'); end if;

  -- 3. message requests (people who aren't friends) and how they were received
  select count(*) filter (where m.joined_at > now() - interval '24 hours'), count(*), count(*) filter (where m.state = 'declined')
    into rq24, rq30, rq_dec
    from public.conversation_members m where m.added_by = u and m.user_id <> u and m.state in ('request', 'declined') and m.joined_at > now() - interval '30 days';
  if rq24 >= 15 then sig := sig || public.botguard_sig('request_burst', 20, 'Many message requests to people who aren''t friends', rq24 || ' in 24 hours');
  elsif rq24 >= 5 then sig := sig || public.botguard_sig('request_burst', 10, 'Many message requests to people who aren''t friends', rq24 || ' in 24 hours'); end if;
  if rq_dec >= 8 then sig := sig || public.botguard_sig('requests_deleted', 20, 'People deleted their message requests', rq_dec || ' in 30 days');
  elsif rq_dec >= 3 then sig := sig || public.botguard_sig('requests_deleted', 10, 'People deleted their message requests', rq_dec || ' in 30 days'); end if;

  -- 4. reached the new-account limits
  if is_new then
    hit := fr24 >= cfg.new_friend_requests_per_day or rq24 >= cfg.new_requests_per_day
      or exists (select 1 from public.friend_requests f where f.sender_id = u and f.created_at > now() - interval '24 hours'
                 group by date_trunc('hour', f.created_at) having count(*) >= cfg.new_friend_requests_per_hour)
      or exists (select 1 from public.conversation_members m where m.added_by = u and m.user_id <> u and m.state in ('request', 'declined') and m.joined_at > now() - interval '24 hours'
                 group by date_trunc('hour', m.joined_at) having count(*) >= cfg.new_requests_per_hour);
    if hit then sig := sig || public.botguard_sig('hit_limits', 10, 'Reached the new-account limits', 'Sent as many friend or message requests as a new account is allowed'); end if;
  end if;

  -- 5. what message requests contained (categories only; message requests only) + the same text to many people
  if scan then
    select count(distinct e.other_id) filter (where e.cats && array['contact', 'phone']), count(distinct e.other_id) filter (where 'payment' = any(e.cats)),
           count(distinct e.other_id) filter (where 'crypto' = any(e.cats)), count(distinct e.other_id) filter (where 'link' = any(e.cats))
      into p_contact, p_pay, p_crypto, p_link
      from public.risk_events e where e.user_id = u and e.kind = 'dm_pattern' and e.created_at > now() - interval '30 days';
    if p_contact > 0 then sig := sig || public.botguard_sig('dm_contact', case when p_contact >= 3 then 20 else 10 end, 'Asked people to move to another app or shared a phone number', 'In message requests to ' || p_contact || case when p_contact = 1 then ' person' else ' people' end); end if;
    if p_pay > 0 then sig := sig || public.botguard_sig('dm_payment', case when p_pay >= 3 then 25 else 15 end, 'Mentioned payments (Cash App, Venmo, gift cards…)', 'In message requests to ' || p_pay || case when p_pay = 1 then ' person' else ' people' end); end if;
    if p_crypto > 0 then sig := sig || public.botguard_sig('dm_crypto', case when p_crypto >= 3 then 25 else 15 end, 'Mentioned crypto, investing or a wallet address', 'In message requests to ' || p_crypto || case when p_crypto = 1 then ' person' else ' people' end); end if;
    if p_link >= 3 then sig := sig || public.botguard_sig('dm_links', 10, 'Sent links to people who aren''t friends', 'In message requests to ' || p_link || ' people'); end if;
    select coalesce(max(z.c), 0) into same from (
      select count(distinct x.conversation_id) as c from public.messages x
        join public.conversation_members o on o.conversation_id = x.conversation_id and o.user_id <> u and o.added_by = u and o.state in ('request', 'declined')
       where x.sender_id = u and x.kind = 'text' and x.deleted_at is null and char_length(x.body) >= 15 and x.created_at > now() - interval '7 days'
       group by md5(lower(regexp_replace(btrim(x.body), '\s+', ' ', 'g')))) z;
    if same >= 8 then sig := sig || public.botguard_sig('same_message', 25, 'Sent the same message to many people', 'Identical message requests to ' || same || ' people in 7 days');
    elsif same >= 3 then sig := sig || public.botguard_sig('same_message', 15, 'Sent the same message to many people', 'Identical message requests to ' || same || ' people in 7 days'); end if;
  end if;

  -- 6. public profile text (bio + display name are public)
  flags := public.botguard_text_flags(coalesce(prof.public_bio, '') || ' ' || coalesce(prof.display_name, ''));
  n := (case when flags && array['contact', 'phone'] then 10 else 0 end) + (case when 'payment' = any(flags) then 10 else 0 end) + (case when 'crypto' = any(flags) then 10 else 0 end);
  if n > 0 then sig := sig || public.botguard_sig('profile_text', least(n, 20), 'Public bio or name points people elsewhere or to money',
    'Mentions ' || array_to_string(array(select case f when 'contact' then 'another app' when 'phone' then 'a phone number' when 'payment' then 'payments' when 'crypto' then 'crypto or investing' end
                                         from unnest(flags) f where f <> 'link'), ', ')); end if;

  -- 7. lots of outreach, no training
  select (select count(*) from public.workouts w where w.user_id = u and not w.deleted) + (select count(*) from public.gps_routes g where g.user_id = u and not g.deleted) into work;
  if work = 0 and age_days >= 1 and (fr14 >= 8 or rq30 >= 8) then
    sig := sig || public.botguard_sig('no_training', 10, 'Lots of outreach, no workouts logged', 'No synced workouts or routes'); end if;

  -- 8. brand-new account reaching out fast
  if is_new and fr24 + rq24 >= 5 then
    sig := sig || public.botguard_sig('new_and_fast', 10, 'New account reaching out fast', 'Account is ' || floor(age_days)::int || case when floor(age_days) = 1 then ' day' else ' days' end || ' old'); end if;

  -- 9. throwaway email provider
  dom := lower(split_part(coalesce(usr.email, ''), '@', 2));
  if dom <> '' and exists (select 1 from public.disposable_email_domains d where d.domain = dom) then
    sig := sig || public.botguard_sig('disposable_email', 10, 'Throwaway email address', dom); end if;

  -- 10. look-alike accounts created together, 11. auto-generated looking username
  if prof.username is not null then
    stem := regexp_replace(prof.username, '[0-9_.]+$', '');
    if char_length(stem) >= 3 then
      select count(*) into n from public.social_profiles p
       where p.id <> u and p.created_at between prof.created_at - interval '30 minutes' and prof.created_at + interval '30 minutes'
         and regexp_replace(p.username, '[0-9_.]+$', '') = stem;
      if n >= 2 then sig := sig || public.botguard_sig('lookalikes', 15, 'Similar accounts joined at the same time', n || ' other accounts named "' || stem || '…" joined within 30 minutes'); end if;
    end if;
    if prof.username ~ '^[a-z._]+[0-9]{4,}$' then sig := sig || public.botguard_sig('numbered_name', 5, 'Username ends in a long number', '@' || prof.username); end if;
  end if;

  -- 12. earlier spam / fake-account decisions still standing
  select count(*) into prior from public.moderation_actions a where a.target_user_id = u and a.action in ('warn', 'restrict_messaging', 'suspend')
     and a.guideline in ('spam', 'authentic') and a.reversed_at is null and a.created_at > now() - interval '180 days';
  if prior > 0 then sig := sig || public.botguard_sig('prior_decision', 15, 'Earlier spam or fake-account decision', prior || case when prior = 1 then ' decision' else ' decisions' end || ' in 180 days'); end if;

  -- trust signals (lower the score)
  if coalesce(prof.is_verified, false) then sig := sig || public.botguard_sig('verified', -25, 'Verified by HYBRD staff', null); end if;
  if work >= 5 then sig := sig || public.botguard_sig('trains', -10, 'Logs workouts', work || ' synced workouts and routes'); end if;
  if coalesce(prof.friend_count, 0) >= 5 then sig := sig || public.botguard_sig('friends', -5, 'Has accepted friendships', prof.friend_count || ' friends'); end if;
  if age_days >= 60 and rep = 0 then sig := sig || public.botguard_sig('established', -5, 'Account older than 60 days', null); end if;

  select coalesce(sum((e->>'points')::int), 0) into total from jsonb_array_elements(sig) e;
  total := greatest(0, least(100, total));
  select coalesce(jsonb_agg(e order by (e->>'points')::int desc), '[]'::jsonb) into sig from jsonb_array_elements(sig) e;
  return jsonb_build_object('score', total, 'level', public.botguard_level(total), 'signals', sig,
    'facts', jsonb_build_object('age_days', floor(age_days)::int, 'new_account', is_new, 'text_signals', scan,
      'friend_requests_24h', fr24, 'friend_requests_14d', fr14, 'friend_requests_answered_14d', fr_answered, 'friend_requests_accepted_14d', fr_acc,
      'message_requests_24h', rq24, 'message_requests_30d', rq30, 'message_requests_deleted_30d', rq_dec,
      'pattern_people', jsonb_build_object('contact', p_contact, 'payment', p_pay, 'crypto', p_crypto, 'link', p_link), 'same_message_people', same,
      'workouts', work, 'friends', coalesce(prof.friend_count, 0), 'spam_reporters_60d', rep, 'other_reporters_60d', rep_other));
end $$;

-- Re-score one account and keep its queue row in step. Staff are never queued. An account marked as a real person
-- re-opens only when its score climbs 15+ points above the cleared score or a new spam / scam report arrives.
create or replace function public.botguard_rescore(u uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare j jsonb; sc integer; f public.risk_flags; th integer; new_rep boolean;
begin
  if u is null then return; end if;
  if exists (select 1 from public.staff_members s where s.user_id = u) then delete from public.risk_flags where user_id = u; return; end if;
  j := public.botguard_score(u);
  sc := (j->>'score')::int;
  th := coalesce((select s.queue_threshold from public.botguard_settings s where s.id = 1), 30);
  select * into f from public.risk_flags x where x.user_id = u;
  if f.user_id is null then
    if sc >= th then insert into public.risk_flags (user_id, score, level, signals) values (u, sc, j->>'level', j->'signals') on conflict (user_id) do nothing; end if;
    return;
  end if;
  if f.status = 'cleared' and sc >= th then
    new_rep := exists (select 1 from public.reports r where r.target_user_id = u and r.reason in ('spam', 'scam', 'fake', 'impersonation') and r.created_at > coalesce(f.reviewed_at, f.first_flagged_at))
            or exists (select 1 from public.message_reports r where r.target_user_id = u and r.reason in ('spam', 'scam', 'fake', 'impersonation') and r.created_at > coalesce(f.reviewed_at, f.first_flagged_at));
    if new_rep or sc >= coalesce(f.cleared_score, 0) + 15 then
      update public.risk_flags set status = 'open', reopened_at = now(),
        reopen_reason = case when new_rep then 'New spam or scam report after being marked as a real person' else 'Score rose after being marked as a real person' end
       where user_id = u;
    end if;
  end if;
  update public.risk_flags set score = sc, level = j->>'level', signals = j->'signals', last_scored_at = now() where user_id = u;
end $$;

-- Re-score everyone with recent activity (cheap at beta scale; called when staff open the queue). Also drops pattern
-- events older than 90 days.
create or replace function public.botguard_refresh() returns integer
language plpgsql security definer set search_path = '' as $$
declare u uuid; n integer := 0;
begin
  delete from public.risk_events where created_at < now() - interval '90 days';
  for u in
    select distinct x.id from (
      select f.sender_id as id from public.friend_requests f where f.created_at > now() - interval '14 days'
      union select m.added_by from public.conversation_members m where m.state in ('request', 'declined') and m.joined_at > now() - interval '30 days' and m.added_by is not null
      union select e.user_id from public.risk_events e where e.created_at > now() - interval '30 days'
      union select r.target_user_id from public.reports r where r.created_at > now() - interval '60 days' and r.target_user_id is not null
      union select r.target_user_id from public.message_reports r where r.created_at > now() - interval '60 days' and r.target_user_id is not null
      union select a.id from auth.users a where a.created_at > now() - interval '14 days'
      union select k.user_id from public.risk_flags k where k.status <> 'actioned') x
    where x.id is not null
    limit 2000
  loop
    perform public.botguard_rescore(u); n := n + 1;
  end loop;
  return n;
end $$;

-- Limits apply to: accounts younger than new_account_days, and (if on) accounts with an open High score. Never to staff
-- or verified accounts.
create or replace function public.botguard_limit_kind(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when u is null or exists (select 1 from public.staff_members s where s.user_id = u)
      or coalesce((select p.is_verified from public.social_profiles p where p.id = u), false) then null
    when (select x.created_at from auth.users x where x.id = u) > now() - make_interval(days => coalesce((select s.new_account_days from public.botguard_settings s where s.id = 1), 7)) then 'new'
    when coalesce((select s.throttle_high_risk from public.botguard_settings s where s.id = 1), true)
      and exists (select 1 from public.risk_flags f where f.user_id = u and f.status = 'open'
                  and f.score >= coalesce((select s.high_threshold from public.botguard_settings s where s.id = 1), 60)) then 'flagged'
    else null end
$$;

-- ---------- server-side limits (triggers) ----------
create or replace function public.botguard_friend_requests_throttle() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text := public.botguard_limit_kind(new.sender_id); cfg public.botguard_settings; w text;
begin
  if k is null then return new; end if;
  select * into cfg from public.botguard_settings s where s.id = 1;
  w := case when k = 'new' then ' for new accounts' else ' right now' end;
  perform public.social_rate_check((select count(*) from public.friend_requests f where f.sender_id = new.sender_id and f.created_at > now() - interval '1 hour'), cfg.new_friend_requests_per_hour, 'friend requests an hour' || w);
  perform public.social_rate_check((select count(*) from public.friend_requests f where f.sender_id = new.sender_id and f.created_at > now() - interval '1 day'), cfg.new_friend_requests_per_day, 'friend requests a day' || w);
  return new;
end $$;
drop trigger if exists botguard_friend_requests_throttle on public.friend_requests;
create trigger botguard_friend_requests_throttle before insert on public.friend_requests for each row execute function public.botguard_friend_requests_throttle();

-- Message requests = someone added to a chat in state 'request' (not friends, not accepted yet).
create or replace function public.botguard_requests_throttle() returns trigger
language plpgsql security definer set search_path = '' as $$
declare me uuid := new.added_by; k text; cfg public.botguard_settings; w text;
begin
  if new.state <> 'request' or me is null or me = new.user_id then return new; end if;
  k := public.botguard_limit_kind(me);
  if k is null then return new; end if;
  select * into cfg from public.botguard_settings s where s.id = 1;
  w := case when k = 'new' then ' for new accounts' else ' right now' end;
  perform public.social_rate_check((select count(*) from public.conversation_members m where m.added_by = me and m.user_id <> me and m.state in ('request', 'declined') and m.joined_at > now() - interval '1 hour'), cfg.new_requests_per_hour, 'message requests an hour' || w);
  perform public.social_rate_check((select count(*) from public.conversation_members m where m.added_by = me and m.user_id <> me and m.state in ('request', 'declined') and m.joined_at > now() - interval '1 day'), cfg.new_requests_per_day, 'message requests a day' || w);
  return new;
end $$;
drop trigger if exists botguard_requests_throttle on public.conversation_members;
create trigger botguard_requests_throttle before insert on public.conversation_members for each row execute function public.botguard_requests_throttle();

-- Pattern check on message REQUESTS only (recipient hasn't accepted). Stores categories, never text. Never blocks or
-- slows a message: any error is swallowed.
create or replace function public.botguard_messages_scan() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cats text[]; other uuid;
begin
  if new.sender_id is null or char_length(coalesce(new.body, '')) < 3 then return null; end if;
  if coalesce((select s.dm_scan from public.botguard_settings s where s.id = 1), 'requests') <> 'requests' then return null; end if;
  select m.user_id into other from public.conversation_members m join public.conversations c on c.id = m.conversation_id
   where m.conversation_id = new.conversation_id and c.kind = 'direct' and m.user_id <> new.sender_id and m.state in ('request', 'declined') limit 1;
  if other is null then return null; end if;
  cats := public.botguard_text_flags(new.body);
  if coalesce(cardinality(cats), 0) > 0 then
    insert into public.risk_events (user_id, kind, cats, other_id) values (new.sender_id, 'dm_pattern', cats, other);
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists botguard_messages_scan on public.messages;
create trigger botguard_messages_scan after insert on public.messages for each row when (new.kind = 'text') execute function public.botguard_messages_scan();

-- A new report re-scores the reported account right away (never blocks the report).
create or replace function public.botguard_after_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin perform public.botguard_rescore(new.target_user_id); exception when others then null; end;
  return null;
end $$;
drop trigger if exists botguard_after_report on public.reports;
create trigger botguard_after_report after insert on public.reports for each row when (new.target_user_id is not null) execute function public.botguard_after_report();
drop trigger if exists botguard_after_report on public.message_reports;
create trigger botguard_after_report after insert on public.message_reports for each row when (new.target_user_id is not null) execute function public.botguard_after_report();

-- Undo path: reinstating an account, a reversed appeal or a lifted decision clears the queue row and the email block.
create or replace function public.botguard_after_decision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- only when the decision being undone is a termination (a reversed appeal of a warning keeps the block)
  if new.action in ('reinstate', 'appeal_reversed')
     and exists (select 1 from public.moderation_actions d where d.id = new.decision_id and d.action = 'terminate') then
    delete from public.signup_blocks where user_id = new.target_user_id;
  end if;
  update public.risk_flags set status = 'cleared', cleared_score = score, reviewed_at = now(), reviewed_by = new.moderator_id, decision_id = null
   where user_id = new.target_user_id and status = 'actioned' and decision_id is not distinct from new.decision_id;
  return null;
end $$;
drop trigger if exists botguard_after_decision on public.moderation_actions;
create trigger botguard_after_decision after insert on public.moderation_actions for each row
  when (new.action in ('reinstate', 'appeal_reversed', 'lift') and new.target_user_id is not null) execute function public.botguard_after_decision();

-- Removed accounts' emails can't sign up again (or be switched to). The check is one indexed lookup.
create or replace function public.botguard_signup_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is not null and (tg_op = 'INSERT' or new.email is distinct from old.email)
     and exists (select 1 from public.signup_blocks b where b.email_hash = public.botguard_email_hash(new.email)) then
    raise exception 'signup_blocked: this email can''t be used for a HYBRD account' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists botguard_signup_guard on auth.users;
create trigger botguard_signup_guard before insert or update of email on auth.users for each row execute function public.botguard_signup_guard();

-- ---------- staff RPCs ----------
create or replace function public.admin_risk_counts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require();
begin
  return jsonb_build_object(
    'open', (select count(*) from public.risk_flags f where f.status = 'open'),
    'high', (select count(*) from public.risk_flags f where f.status = 'open' and f.level = 'high'),
    'cleared_30d', (select count(*) from public.risk_flags f where f.status = 'cleared' and f.reviewed_at > now() - interval '30 days'),
    'actioned_30d', (select count(*) from public.risk_flags f where f.status = 'actioned' and f.reviewed_at > now() - interval '30 days'),
    'last_scored_at', (select max(f.last_scored_at) from public.risk_flags f));
end $$;

-- The queue. p_status: open | high | cleared | actioned | all. Re-scores recent activity first unless p_refresh = false.
create or replace function public.admin_risk_queue(p_status text default 'open', p_q text default null, p_refresh boolean default true, p_limit integer default 100) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := public.staff_require(); q text := lower(btrim(coalesce(p_q, ''))); n integer := 0;
begin
  if p_status not in ('open', 'high', 'cleared', 'actioned', 'all') then raise exception 'admin_invalid: status' using errcode = 'P0001'; end if;
  if p_refresh then n := public.botguard_refresh(); end if;
  return jsonb_build_object('refreshed', n, 'at', now(), 'rows', coalesce((select jsonb_agg(r order by (r->>'score')::int desc, r->>'first_flagged_at' desc) from (
    select jsonb_build_object('user', public.admin_person(f.user_id) || jsonb_build_object('avatar_path', p.avatar_path),
      'score', f.score, 'level', f.level, 'status', f.status, 'signals', f.signals, 'first_flagged_at', f.first_flagged_at, 'last_scored_at', f.last_scored_at,
      'reviewed_at', f.reviewed_at, 'reviewed_by', public.admin_person(f.reviewed_by), 'reopened_at', f.reopened_at, 'reopen_reason', f.reopen_reason,
      'joined_at', u.created_at, 'user_status', public.admin_user_status(f.user_id)) as r
      from public.risk_flags f join auth.users u on u.id = f.user_id left join public.social_profiles p on p.id = f.user_id
     where (p_status = 'all' or (p_status = 'high' and f.status = 'open' and f.level = 'high') or f.status = p_status)
       and (q = '' or p.username ilike '%' || q || '%' or p.display_name ilike '%' || q || '%')
     order by f.score desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) z), '[]'::jsonb));
end $$;

-- One account: fresh score, signals, counts, public profile text, reports against them (links into the existing report
-- cases, where reported content is visible), decisions, and the queue row. Never private message text.
create or replace function public.admin_risk_case(p_user uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := public.staff_require(); j jsonb; f public.risk_flags; usr record; prof record;
begin
  select x.id, x.email, x.created_at, x.last_sign_in_at into usr from auth.users x where x.id = p_user;
  if usr.id is null then raise exception 'admin_not_found: account not found' using errcode = 'P0001'; end if;
  perform public.botguard_rescore(p_user);
  j := public.botguard_score(p_user);
  select * into f from public.risk_flags x where x.user_id = p_user;
  select p.public_bio, p.display_name, p.avatar_path, p.created_at, p.privacy into prof from public.social_profiles p where p.id = p_user;
  return jsonb_build_object(
    'user', public.admin_person(p_user) || jsonb_build_object('avatar_path', prof.avatar_path),
    'user_status', public.admin_user_status(p_user),
    'staff_role', (select s.role from public.staff_members s where s.user_id = p_user),
    'email', case when public.is_owner() then usr.email else null end,
    'email_domain', lower(split_part(coalesce(usr.email, ''), '@', 2)),
    'joined_at', usr.created_at, 'last_sign_in_at', usr.last_sign_in_at, 'profile_created_at', prof.created_at,
    'public_bio', prof.public_bio, 'profile_flags', to_jsonb(public.botguard_text_flags(coalesce(prof.public_bio, '') || ' ' || coalesce(prof.display_name, ''))),
    'score', j->'score', 'level', j->'level', 'signals', j->'signals', 'facts', j->'facts',
    'flag', case when f.user_id is null then null else jsonb_build_object('status', f.status, 'first_flagged_at', f.first_flagged_at, 'reviewed_at', f.reviewed_at,
      'reviewed_by', public.admin_person(f.reviewed_by), 'cleared_score', f.cleared_score, 'decision_id', f.decision_id, 'reopened_at', f.reopened_at, 'reopen_reason', f.reopen_reason) end,
    'signup_blocked', exists (select 1 from public.signup_blocks b where b.user_id = p_user),
    'reports', coalesce((select jsonb_agg(r order by r->>'created_at' desc) from (
        select jsonb_build_object('store', 'social', 'id', r.id, 'reason', r.reason, 'target_type', r.target_type, 'status', public.admin_status_of('social', r.status), 'created_at', r.created_at) as r
          from public.reports r where r.target_user_id = p_user and r.created_at > now() - interval '180 days'
        union all
        select jsonb_build_object('store', 'messages', 'id', r.id, 'reason', r.reason, 'target_type', r.target_type, 'status', public.admin_status_of('messages', r.status), 'created_at', r.created_at)
          from public.message_reports r where r.target_user_id = p_user and r.created_at > now() - interval '180 days'
        limit 50) z), '[]'::jsonb),
    'decisions', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'guideline', a.guideline, 'note', a.note, 'internal', a.internal_note,
        'ends_at', a.ends_at, 'reversed_at', a.reversed_at, 'created_at', a.created_at, 'moderator', public.admin_person(a.moderator_id)) order by a.created_at desc)
        from (select * from public.moderation_actions a where a.target_user_id = p_user order by a.created_at desc limit 30) a), '[]'::jsonb));
end $$;

-- Staff actions. clear = "Real person" (stays out of the queue unless clearly new signals) · reopen · warn ·
-- restrict_messaging · suspend (through admin_enforce: same rules, notes, appeals) · remove (owners: terminate +
-- clean-up + optional email block). Returns {decision_id, ...counts}.
create or replace function public.admin_risk_act(p_user uuid, p_action text, p_note text default null, p_internal text default null, p_days integer default null,
  p_guideline text default null, p_block_email boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(); my_role text := public.staff_role(); their_role text; aid uuid; j jsonb; sc integer;
  n_fr integer := 0; n_rq integer := 0; n_sess integer := 0; blocked boolean := false; em text;
begin
  if p_action not in ('clear', 'reopen', 'warn', 'restrict_messaging', 'suspend', 'remove') then raise exception 'admin_invalid: action' using errcode = 'P0001'; end if;
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then raise exception 'admin_not_found: account not found' using errcode = 'P0001'; end if;
  if p_user = me then raise exception 'mod_self: you can''t take action on your own account' using errcode = 'P0001'; end if;
  select s.role into their_role from public.staff_members s where s.user_id = p_user;
  if their_role is not null then raise exception 'staff_target: staff accounts aren''t part of Bot & scam watch' using errcode = 'P0001'; end if;
  if p_internal is not null and char_length(p_internal) > 1000 then raise exception 'admin_note: the internal note is too long' using errcode = 'P0001'; end if;
  j := public.botguard_score(p_user); sc := (j->>'score')::int;
  insert into public.risk_flags (user_id, score, level, signals) values (p_user, sc, j->>'level', j->'signals') on conflict (user_id) do nothing;

  if p_action = 'clear' then
    update public.risk_flags set status = 'cleared', cleared_score = sc, score = sc, level = j->>'level', signals = j->'signals', reviewed_at = now(), reviewed_by = me,
      reopened_at = null, reopen_reason = null, last_scored_at = now() where user_id = p_user;
    insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note) values (me, p_user, 'risk_clear', left(nullif(btrim(coalesce(p_internal, '')), ''), 1000)) returning id into aid;
    return jsonb_build_object('decision_id', aid);
  end if;
  if p_action = 'reopen' then
    update public.risk_flags set status = 'open', reopened_at = now(), reopen_reason = 'Re-opened by staff', reviewed_at = now(), reviewed_by = me where user_id = p_user;
    insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note) values (me, p_user, 'risk_reopen', left(nullif(btrim(coalesce(p_internal, '')), ''), 1000)) returning id into aid;
    return jsonb_build_object('decision_id', aid);
  end if;

  if p_action = 'remove' then
    if my_role <> 'owner' then raise exception 'owner_only: only an owner can remove an account' using errcode = 'P0001'; end if;
    aid := public.admin_enforce(p_user, 'terminate', coalesce(p_guideline, 'authentic'), p_note, p_internal, null, null, null);
    update public.friend_requests set status = 'cancelled', responded_at = now() where sender_id = p_user and status = 'pending';
    get diagnostics n_fr = row_count;
    update public.conversation_members m set state = 'declined' from public.conversations c
     where c.id = m.conversation_id and m.added_by = p_user and m.user_id <> p_user and m.state = 'request';
    get diagnostics n_rq = row_count;
    if to_regclass('auth.sessions') is not null then
      execute 'delete from auth.sessions where user_id = $1' using p_user;
      get diagnostics n_sess = row_count;
    end if;
    if coalesce(p_block_email, true) then
      select x.email into em from auth.users x where x.id = p_user;
      if em is not null and em <> '' then
        insert into public.signup_blocks (email_hash, user_id, reason, created_by) values (public.botguard_email_hash(em), p_user, left(btrim(p_note), 500), me)
        on conflict (email_hash) do update set user_id = excluded.user_id, reason = excluded.reason, created_by = excluded.created_by, created_at = now();
        blocked := true;
      end if;
    end if;
    insert into public.moderation_actions (moderator_id, target_user_id, action, decision_id, internal_note)
    values (me, p_user, 'risk_remove', aid, 'Bot & scam watch clean-up: ' || n_fr || ' pending friend requests cancelled, ' || n_rq || ' message requests hidden, '
      || n_sess || ' sessions signed out' || case when blocked then ', email blocked from signing up again' else '' end || '.');
  else
    aid := public.admin_enforce(p_user, p_action, coalesce(p_guideline, 'spam'), p_note, p_internal, p_days, null, null);
  end if;
  update public.risk_flags set status = 'actioned', decision_id = aid, score = sc, level = j->>'level', signals = j->'signals', reviewed_at = now(), reviewed_by = me,
    last_scored_at = now() where user_id = p_user;
  return jsonb_build_object('decision_id', aid, 'friend_requests_cancelled', n_fr, 'message_requests_hidden', n_rq, 'sessions_revoked', n_sess, 'email_blocked', blocked);
end $$;

create or replace function public.admin_risk_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.staff_require(); s public.botguard_settings;
begin
  select * into s from public.botguard_settings x where x.id = 1;
  return jsonb_build_object('queue_threshold', s.queue_threshold, 'high_threshold', s.high_threshold, 'new_account_days', s.new_account_days,
    'new_requests_per_hour', s.new_requests_per_hour, 'new_requests_per_day', s.new_requests_per_day,
    'new_friend_requests_per_hour', s.new_friend_requests_per_hour, 'new_friend_requests_per_day', s.new_friend_requests_per_day,
    'throttle_high_risk', s.throttle_high_risk, 'dm_scan', s.dm_scan, 'updated_at', s.updated_at, 'updated_by', public.admin_person(s.updated_by),
    'signup_blocks', (select count(*) from public.signup_blocks));
end $$;

-- Owners only. Keys not given keep their value. Turning text checks off deletes every stored pattern event.
create or replace function public.admin_risk_set_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.staff_require(true); before public.botguard_settings; after public.botguard_settings;
begin
  select * into before from public.botguard_settings x where x.id = 1;
  begin
    update public.botguard_settings set
      queue_threshold = coalesce((p->>'queue_threshold')::smallint, queue_threshold),
      high_threshold = coalesce((p->>'high_threshold')::smallint, high_threshold),
      new_account_days = coalesce((p->>'new_account_days')::smallint, new_account_days),
      new_requests_per_hour = coalesce((p->>'new_requests_per_hour')::smallint, new_requests_per_hour),
      new_requests_per_day = coalesce((p->>'new_requests_per_day')::smallint, new_requests_per_day),
      new_friend_requests_per_hour = coalesce((p->>'new_friend_requests_per_hour')::smallint, new_friend_requests_per_hour),
      new_friend_requests_per_day = coalesce((p->>'new_friend_requests_per_day')::smallint, new_friend_requests_per_day),
      throttle_high_risk = coalesce((p->>'throttle_high_risk')::boolean, throttle_high_risk),
      dm_scan = coalesce(p->>'dm_scan', dm_scan),
      updated_by = me, updated_at = now()
     where id = 1 returning * into after;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'admin_invalid: those settings are out of range' using errcode = 'P0001';
  end;
  if before.dm_scan = 'requests' and after.dm_scan = 'off' then delete from public.risk_events where kind = 'dm_pattern'; end if;
  insert into public.moderation_actions (moderator_id, target_user_id, action, internal_note)
  values (me, null, 'risk_settings', left('Bot & scam watch settings changed: ' || (
    select coalesce(string_agg(k || ' ' || (to_jsonb(before)->>k) || ' → ' || (to_jsonb(after)->>k), ', '), 'no change')
      from jsonb_object_keys(to_jsonb(after) - 'updated_at' - 'updated_by' - 'id') k where (to_jsonb(before)->>k) is distinct from (to_jsonb(after)->>k)), 1000));
  return public.admin_risk_settings();
end $$;

-- ---------- grants ----------
revoke execute on function public.botguard_text_flags(text), public.botguard_email_norm(text), public.botguard_email_hash(text), public.botguard_sig(text, integer, text, text),
  public.botguard_level(integer), public.botguard_score(uuid), public.botguard_rescore(uuid), public.botguard_refresh(), public.botguard_limit_kind(uuid),
  public.botguard_friend_requests_throttle(), public.botguard_requests_throttle(), public.botguard_messages_scan(), public.botguard_after_report(),
  public.botguard_after_decision(), public.botguard_signup_guard() from public, anon, authenticated;
revoke execute on function public.admin_risk_counts(), public.admin_risk_queue(text, text, boolean, integer), public.admin_risk_case(uuid),
  public.admin_risk_act(uuid, text, text, text, integer, text, boolean), public.admin_risk_settings(), public.admin_risk_set_settings(jsonb) from public, anon;
grant execute on function public.admin_risk_counts(), public.admin_risk_queue(text, text, boolean, integer), public.admin_risk_case(uuid),
  public.admin_risk_act(uuid, text, text, text, integer, text, boolean), public.admin_risk_settings(), public.admin_risk_set_settings(jsonb) to authenticated;

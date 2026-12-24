// Owner Audience Insights: country resolution from IANA time zone / locale, age bucketing, gender normalization,
// daily activity aggregation, server-JSON mapping, owner-only guards (demo backend + SQL source), and UI wiring.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-insights.ts
import { readFileSync } from 'node:fs';
import {
  ageBucket, ageFromBirthDate, aggregateDaily, countryFlag, countryFromLocale, countryFromTimeZone, countryName, dailySummary, mapInsights,
  normalizeGender, pct, resolveCountry,
} from '../src/lib/insights.ts';
import { can } from '../src/admin/core.ts';
import { DemoAdmin } from '../src/admin/demo.ts';
import { demoInsights } from '../src/admin/insightsDemo.ts';

let n = 0, failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

// ---- country
check('America/Puerto_Rico → PR', countryFromTimeZone('America/Puerto_Rico') === 'PR');
check('America/New_York → US', countryFromTimeZone('America/New_York') === 'US');
check('legacy alias US/Eastern → US', countryFromTimeZone('US/Eastern') === 'US');
check('Europe/Madrid → ES', countryFromTimeZone('Europe/Madrid') === 'ES');
check('America/Mexico_City → MX', countryFromTimeZone('America/Mexico_City') === 'MX');
check('Europe/London → GB', countryFromTimeZone('Europe/London') === 'GB');
check('case-insensitive zone', countryFromTimeZone('america/puerto_rico') === 'PR');
check('UTC / unknown zone → null', countryFromTimeZone('UTC') === null && countryFromTimeZone('Etc/GMT+5') === null && countryFromTimeZone('') === null && countryFromTimeZone(undefined) === null);
check('locale es-PR → PR', countryFromLocale('es-PR') === 'PR');
check('locale zh-Hant-TW → TW', countryFromLocale('zh-Hant-TW') === 'TW');
check('locale underscore en_GB → GB', countryFromLocale('en_GB') === 'GB');
check('locale without region → null', countryFromLocale('es') === null && countryFromLocale('en-419') === null);
check('time zone wins over locale', JSON.stringify(resolveCountry('America/Puerto_Rico', ['en-US'])) === JSON.stringify({ code: 'PR', source: 'timezone' }));
check('locale fallback when zone unknown', JSON.stringify(resolveCountry('UTC', ['en', 'es-MX'])) === JSON.stringify({ code: 'MX', source: 'locale' }));
check('nothing known → null', resolveCountry('UTC', ['en']).code === null);
check('country names + flags', countryName('PR') === 'Puerto Rico' && countryName('Unknown') === 'Unknown' && countryFlag('US') === '🇺🇸' && countryFlag('Unknown') === '🌐');

// ---- age
check('age buckets edges', ageBucket(13) === '13–17' && ageBucket(17) === '13–17' && ageBucket(18) === '18–24' && ageBucket(24) === '18–24' && ageBucket(25) === '25–34' && ageBucket(35) === '35–44' && ageBucket(45) === '45–54' && ageBucket(54) === '45–54' && ageBucket(55) === '55+' && ageBucket(90) === '55+');
check('missing / invalid age → Not set', ageBucket(null) === 'Not set' && ageBucket(undefined) === 'Not set' && ageBucket(0) === 'Not set' && ageBucket(12) === 'Not set' && ageBucket(NaN) === 'Not set' && ageBucket(150) === 'Not set');
check('age from birth date', ageFromBirthDate('2000-06-15', new Date(2026, 11, 24)) === 26 && ageFromBirthDate('2000-12-25', new Date(2026, 11, 24)) === 25 && ageFromBirthDate('bad') === null);

// ---- gender
check('gender normalization', normalizeGender('male') === 'Male' && normalizeGender('Female') === 'Female' && normalizeGender(' F ') === 'Female' && normalizeGender('nonbinary') === 'Other / Prefer not to say' && normalizeGender('') === 'Not set' && normalizeGender(null) === 'Not set' && normalizeGender(undefined) === 'Not set');

// ---- daily aggregation
const today = new Date(Date.UTC(2026, 11, 24, 15));
const recs = [
  { userId: 'a', day: '2026-12-24', type: 'run' }, { userId: 'a', day: '2026-12-24', type: 'strength' }, { userId: 'b', day: '2026-12-24', type: 'walk' },
  { userId: 'b', day: '2026-12-22', type: 'hyrox' }, { userId: 'c', day: '2026-12-23', type: 'rest' }, { userId: 'c', day: '2026-12-23', type: 'run', deleted: true },
  { userId: 'c', day: '2026-12-23', type: 'run', sample: true }, { userId: 'a', day: '2026-12-10', type: 'cycle' }, { userId: 'a', day: '2026-12-25', type: 'run' },
];
const s7 = aggregateDaily(recs, 7, today);
check('7-day series zero-filled and ordered', s7.length === 7 && s7[0].day === '2026-12-18' && s7[6].day === '2026-12-24');
check('counts activities + distinct active users per day', s7[6].activities === 3 && s7[6].activeUsers === 2 && s7[4].activities === 1 && s7[4].activeUsers === 1);
check('rest days, deleted and sample workouts are skipped', s7[5].activities === 0 && s7[5].activeUsers === 0);
check('future days excluded, out-of-range excluded', s7.every((p) => p.day <= '2026-12-24') && s7.reduce((a, p) => a + p.activities, 0) === 4);
const sum = dailySummary(s7);
check('daily summary avg + peak (latest peak on ties)', sum.total === 4 && sum.dailyAvg === 0.6 && sum.peakDay === '2026-12-24' && sum.peakCount === 3, sum);
check('empty summary', dailySummary(aggregateDaily([], 30, today)).peakDay === null);

// ---- mapping
const m = mapInsights({ days: 14, totals: { members: 2, active_in_range: 2, countries: 1 }, countries: [{ country_code: 'PR', users_count: 2, active_users_count: 2 }],
  age: { buckets: [{ bucket: '25–34', count: 2 }], known: 2, average: 30 }, gender: [{ label: 'Male', count: 2 }], daily: [{ day: '2026-12-24', activities_count: 1, active_users_count: 1 }], types: [] });
check('mapping fills every age bucket and gender label', m.days === 14 && m.age.buckets.length === 7 && m.gender.length === 4 && m.age.buckets.find((b) => b.bucket === 'Not set')!.count === 0 && m.countries[0].code === 'PR');
check('mapping tolerates null / bad range', mapInsights(null).days === 30 && mapInsights({ days: 5 }).daily.length === 0);
check('percent', pct(1, 3) === 33.3 && pct(1, 0) === 0);

// ---- owner-only guards
check('staff permission is owner-only (nav + route gate)', can('owner', 'staff') && !can('moderator', 'staff') && !can(null, 'staff'));
const app = src('src/admin/AdminApp.tsx');
check('Insights nav item is owner-only', /\{ to: '\/insights', label: 'Insights', icon: 'globe', owner: true \}/.test(app));
check('Insights route shows Owners only to non-owners', /path="\/insights" element=\{can\(me\.role, 'staff'\) \? <Insights \/> : <OwnerOnly \/>\}/.test(app));
check('Insights page is a lazy chunk', /lazy\(\(\) => import\('\.\/insights'\)/.test(app));

const mem = new Map<string, string>();
const kv = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
void kv;
const demo = new DemoAdmin({ load: () => null, save: () => undefined, deviceCases: () => [], helpKV: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined } } as never);
const rejects = async (name: string, fn: () => Promise<unknown>, re: RegExp) => { try { await fn(); check(name, false, 'no error'); } catch (e) { check(name, re.test(String((e as Error).message)), (e as Error).message); } };
await rejects('demo: signed out cannot read insights', () => demo.insights(30), /not_staff/);
await demo.signIn('moderator@demo.hybrd', 'hybrd-mod', true);
await rejects('demo: moderator cannot read insights', () => demo.insights(30), /owner_only/);
await demo.signIn('owner@demo.hybrd', 'hybrd-owner', true);
const di = await demo.insights(7);
check('demo: owner gets 7-day sample insights', di.days === 7 && di.daily.length === 7 && di.countries.length > 3 && di.totals.members > 0);
check('demo sample totals add up', demoInsights(30).age.buckets.reduce((a, b) => a + b.count, 0) === demoInsights(30).totals.members && demoInsights(30).gender.reduce((a, b) => a + b.count, 0) === demoInsights(30).totals.members && demoInsights(30).countries.reduce((a, c) => a + c.users, 0) === demoInsights(30).totals.members);
const ui = src('src/admin/insights.tsx');
check('demo data is labelled as sample in the UI', /Sample data · Admin Demo mode, not real HYBRD stats/.test(ui));
check('privacy note: time zone / language, no IP or GPS', /no IP address and no GPS/.test(ui));

// ---- SQL migration
const mig = src('supabase/migrations/20261224050000_owner_audience_insights.sql');
const schema = src('supabase/schema.sql');
check('migration mirrored in schema.sql', schema.includes(mig.trim()));
check('insights RPC is owner-only via staff_require(true)', /function public\.admin_audience_insights[\s\S]*?perform public\.staff_require\(true\)/.test(mig));
check('RPCs pin search_path', (mig.match(/security definer set search_path = public, pg_temp/g) || []).length === 2);
check('execute revoked from public + anon', /revoke all on function public\.admin_audience_insights\(integer\) from public, anon;/.test(mig) && /revoke all on function public\.audience_touch\(text, text\) from public, anon;/.test(mig));
check('presence table: RLS on, no API grants', /alter table public\.audience_presence enable row level security;/.test(mig) && /revoke all on public\.audience_presence from public, anon, authenticated;/.test(mig));
check('country constrained to ISO alpha-2', /country_code ~ '\^\[A-Z\]\{2\}\$'/.test(mig));
check('no IP / GPS columns', !/\bip\b|inet|\blat\b|\blng\b|\blon\b|latitude|longitude/i.test(mig.replace(/--.*$/gm, '')));
check('reuses profiles.data age/sex and workouts', /public\.profiles p/.test(mig) && /pdata->>'age'/.test(mig) && /pdata->>'sex'/.test(mig) && /public\.workouts w/.test(mig));
const sync = src('src/lib/audienceSync.ts');
check('client sends only country code + source', /sb\.rpc\('audience_touch', \{ p_country: c\.code, p_source: c\.source \}\)/.test(sync) && !/geolocation|fetch\(/.test(sync));

console.log(`\n${n - failed}/${n} checks passed`);
if (failed) process.exit(1);

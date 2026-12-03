// Private beta invite gate + Supabase client config + search-engine hiding.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-beta.ts
import { readFileSync, readdirSync, statSync } from 'node:fs';
import vm from 'node:vm';
import { normalizeCode, gateEnabled, codeMatches, isPublicPath, isAuthLanding, isUnlocked, unlock, stripInvite, shouldGate, BETA_LS_KEY } from '../src/lib/beta.ts';

let failed = 0, n = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };
const src = (p: string) => readFileSync(p, 'utf8');

// ---------- config.js ----------
const sandbox: { window: { HYBRD_CONFIG?: Record<string, unknown> } } = { window: {} };
vm.runInNewContext(src('public/config.js'), sandbox);
const cfg = sandbox.window.HYBRD_CONFIG!;
check('config.js: beta gate on', cfg.betaGateEnabled === true);
check('config.js: clean invite code', typeof cfg.betaInviteCode === 'string' && /^[A-Z0-9-]{6,32}$/.test(cfg.betaInviteCode as string), cfg.betaInviteCode);
check('config.js: Supabase URL is an https *.supabase.co project URL', /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(String(cfg.supabaseUrl)), cfg.supabaseUrl);
const key = String(cfg.supabaseAnonKey);
const jwtRole = (k: string) => { try { return JSON.parse(Buffer.from(k.split('.')[1], 'base64url').toString()).role; } catch { return null; } };
check('config.js: client key is publishable or anon (never secret/service_role)', key.startsWith('sb_publishable_') || jwtRole(key) === 'anon', key.slice(0, 16));
check('config.js: no sb_secret_ key', !/sb_secret_/.test(src('public/config.js')));

// ---------- pure gate rules ----------
const on = { betaGateEnabled: true, betaInviteCode: 'HYBRD-BETA-26' };
check('normalize: trims, upper-cases, spaces → dashes', normalizeCode('  hybrd beta 26 ') === 'HYBRD-BETA-26');
check('gate off when disabled', !gateEnabled({ betaGateEnabled: false, betaInviteCode: 'X' }) && !shouldGate({ betaGateEnabled: false, betaInviteCode: 'X' }, mem(), '/', ''));
check('gate off when no code configured (never locks everyone out)', !gateEnabled({ betaGateEnabled: true, betaInviteCode: '' }));
check('gate off when config missing', !gateEnabled(undefined));
check('gate requires literal true', !gateEnabled({ betaGateEnabled: 'true', betaInviteCode: 'X' }));
check('code match is case-insensitive', codeMatches(on, 'hybrd-beta-26') && !codeMatches(on, 'HYBRD-BETA-25') && !codeMatches(on, ''));
const ls = mem();
check('locked before unlock', shouldGate(on, ls, '/', '') && !isUnlocked(on, ls));
check('wrong code does not unlock or store', !unlock(on, ls, 'nope') && ls.m.size === 0);
check('right code unlocks and stores normalized code', unlock(on, ls, ' hybrd-beta-26') && ls.getItem(BETA_LS_KEY) === 'HYBRD-BETA-26' && !shouldGate(on, ls, '/train', ''));
check('rotating the code re-locks old unlocks', shouldGate({ ...on, betaInviteCode: 'HYBRD-BETA-27' }, ls, '/', ''));
check('legal pages stay public', ['/legal', '/legal/', '/legal/terms', '/legal/delete-account'].every((p) => isPublicPath(p) && !shouldGate(on, mem(), p, '')));
check('shared activity links stay public (/a?id=, /shared/*)', !shouldGate(on, mem(), '/a', '?id=123') && isPublicPath('/shared/x'));
check('app routes are gated', ['/', '/train', '/messages', '/sign-in', '/legalese'].every((p) => shouldGate(on, mem(), p, '')));
check('Supabase email landings (?next=…) pass the gate', isAuthLanding('?next=reset-password&code=abc') && !shouldGate(on, mem(), '/', '?next=account'));
check('stripInvite removes only invite', stripInvite('?invite=HYBRD-BETA-26') === '' && stripInvite('?a=1&invite=x&b=2') === '?a=1&b=2');
check('throwing storage = locked, not a crash', shouldGate(on, { getItem: () => { throw new Error('x'); }, setItem: () => {} }, '/', ''));

// ---------- wiring ----------
const main = src('src/main.tsx'), html = src('index.html'), app = src('src/App.tsx'), settings = src('src/pages/Settings.tsx');
check('main.tsx: captureInvite() before render and BetaGate wraps the app', main.indexOf('captureInvite()') > 0 && main.indexOf('captureInvite()') < main.indexOf('createRoot(') && /<BetaGate>[\s\S]*<App \/>[\s\S]*<\/BetaGate>/.test(main));
check('index.html: noindex, nofollow', /<meta name="robots" content="noindex, nofollow"/.test(html));
check('robots.txt disallows everything', /User-agent: \*\s*\nDisallow: \/\s*$/.test(src('public/robots.txt')));
check('BETA tag in desktop sidebar + Settings › About, not in the phone top bar', /side-brand"><Brand \/><BetaTag/.test(app) && /<BetaTag \/>/.test(settings) && !/className="topbar"[^\n]*BetaTag/.test(app));
const gate = src('src/components/BetaGate.tsx');
check('gate screen: brand lockup, invite input, Enter Beta, legal links', /<Brand/.test(gate) && /data-testid="beta-code"/.test(gate) && /Enter Beta/.test(gate) && /<LegalLinks/.test(gate));

// ---------- secrets / names ----------
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = `${d}/${f}`; return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = ['src', 'public', 'supabase', 'tools'].flatMap(walk).filter((f) => /\.(ts|tsx|js|mjs|json|html|css|sql|md|txt)$/.test(f) && !f.endsWith('test-beta.ts'));
const leaks = files.filter((f) => { const s = src(f); return /sb_secret_[A-Za-z0-9]/.test(s) || /eyJ[\w-]+\.eyJ[\w-]*InNlcnZpY2Vfcm9sZSI/.test(s); });
check('no secret / service_role key anywhere in src, public, supabase, tools', leaks.length === 0, leaks);

console.log(`\n${n - failed}/${n} passed`);
if (failed) process.exit(1);

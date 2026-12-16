// Owner Code section (v1.9): lock rules, the preview demo backend (mirrors the database), diff/patch/export helpers, the
// build-time source snapshot (allowlist + secret scan) and source wiring (owner-only route + nav, no hard-coded lock
// credentials, snapshot never precached). The database side is tested in tools/sql/test-code.sql.
// Run: node --experimental-strip-types --import ./tools/ts-resolve.mjs tools/test-code.ts
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { validateLock, passwordStrength, lockFailText, codeErrorText, openDrafts, draftStale, pathAllowed, buildTree, searchSource, lineDiff, diffStats, unifiedDiff, buildExport, buildPatch, sha256Hex, mapDraft, mapUnlock, mapStatus, langOf, type Draft } from '../src/admin/codeCore.ts';
import { can, friendlyAdminError } from '../src/admin/core.ts';
import { DemoAdmin } from '../src/admin/demo.ts';
import { collectSource, excludedByName, secretIn } from './source-bundle.mjs';

let n = 0, failed = 0;
const check = (name: string, cond: boolean, detail?: unknown) => { n++; if (!cond) { failed++; console.error('FAIL', name, detail ?? ''); } else console.log('ok', name); };
const errText = (e: unknown) => ((e as { code?: string }).code || '') + ' ' + (e as Error).message;
const rejects = async (name: string, fn: () => Promise<unknown>, re: RegExp) => { try { await fn(); check(name, false, 'no error'); } catch (e) { check(name, re.test(errText(e)), errText(e)); } };
const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const MIN = 60_000;

(async () => {
  // ---------- permissions ----------
  check('Code is owner-only', can('owner', 'code') && !can('moderator', 'code') && !can(null, 'code'));

  // ---------- lock rules (mirror code_lock_validate) ----------
  check('username too short', !!validateLock('jo', 'a long password here'));
  check('username with spaces', !!validateLock('jose code', 'a long password here'));
  check('password under 12', !!validateLock('josecode', 'short-pass'));
  check('password containing username', !!validateLock('josecode', 'my-JoseCode-2026!'));
  check('confirm must match', /match/.test(validateLock('josecode', 'Correct Horse 9!', 'Correct Horse 8!') || ''));
  check('good credentials pass', validateLock(' JoseCode ', 'Correct Horse Battery 9', 'Correct Horse Battery 9') === null);
  check('strength meter', passwordStrength('short') === 0 && passwordStrength('aaaaaaaaaaaa') === 1 && passwordStrength('Correct Horse Battery 9') === 3);
  check('wrong-try text shows tries left', /2 tries left/.test(lockFailText({ ok: false, error: 'code_lock_bad', attemptsLeft: 2 })));
  check('lockout text shows minutes', /closed for 12 more minutes/.test(lockFailText({ ok: false, error: 'code_lock_blocked', lockedUntil: 1_000_000 + 11.5 * MIN }, 1_000_000)));
  check('server errors → words', /locked itself/.test(friendlyAdminError(new Error('code_locked: x'))) && /isn’t installed/.test(codeErrorText(new Error('Could not find the function public.code_lock_status(p_token) in the schema cache'))));
  check('non-code errors fall through to staff wording', /staff list/.test(friendlyAdminError(new Error('not_staff: x'))));

  // ---------- mapping ----------
  const dj = { id: 'd1', path: 'src/App.tsx', base_sha: 'aa', base_build: 'B1', content_sha: 'cc', size: 10, note: 'n', author: { id: 'u', name: 'Jose', username: 'jose' }, created_at: '2026-12-16T09:00:00Z', status: 'draft', reverted_by: null, reverted_at: null, deployed_at: null };
  const md = mapDraft(dj);
  check('mapDraft', md.author?.name === 'Jose' && md.createdAt === Date.parse('2026-12-16T09:00:00Z') && md.content === undefined && md.status === 'draft');
  check('mapUnlock ok/fail', (mapUnlock({ ok: true, token: 't', expires_at: '2026-12-16T10:00:00Z' }) as { token: string }).token === 't' && mapUnlock({ ok: false, error: 'code_lock_bad', attempts_left: 3 }).ok === false);
  check('mapStatus', mapStatus({ configured: true, locked_until: null, unlocked: false, idle_minutes: 10, max_minutes: 60 }).configured);

  // ---------- paths, drafts ----------
  check('allowed paths', ['src/App.tsx', 'supabase/migrations/x.sql', 'public/robots.txt'].every(pathAllowed));
  check('refused paths', ['../x', 'src/../x', '.env', 'src/.env.local', 'node_modules/a.js', 'dist/index.html', '/etc/passwd', 'a//b', '.git/config'].every((p) => !pathAllowed(p)));
  const mk = (id: string, path: string, at: number, status: Draft['status'] = 'draft', baseSha = 'h1'): Draft => ({ id, path, baseSha, baseBuild: 'B', contentSha: 'x', size: 1, note: null, author: null, createdAt: at, status, revertedBy: null, revertedAt: null, deployedAt: null });
  const od = openDrafts([mk('a', 'f1', 1), mk('b', 'f1', 3), mk('c', 'f1', 5, 'reverted'), mk('d', 'f2', 2, 'deployed')]);
  check('open draft = newest non-reverted', od.get('f1')?.id === 'b' && !od.has('f2'));
  check('stale when the file changed since', draftStale({ baseSha: 'h1' }, { h: 'h2' }) && !draftStale({ baseSha: 'h1' }, { h: 'h1' }));

  // ---------- tree + search ----------
  const tree = buildTree([{ p: 'src/b.ts' }, { p: 'src/a/x.ts' }, { p: 'README.md' }, { p: 'src/a.ts' }]);
  check('tree: folders first, sorted', tree[0].name === 'src' && tree[1].name === 'README.md' && tree[0].children[0].name === 'a' && tree[0].children[0].dir && tree[0].children[1].name === 'a.ts');
  const files = [{ p: 'a.ts', c: 'const Foo = 1;\nfoo();\nbar' }, { p: 'b.ts', c: 'nothing here' }];
  const s1 = searchSource(files, 'foo');
  check('search: case-insensitive by default', s1.hits.length === 2 && s1.files === 1 && s1.hits[1].line === 2);
  check('search: match case', searchSource(files, 'Foo', { caseSensitive: true }).hits.length === 1);
  check('search: needs 2 characters', searchSource(files, 'f').hits.length === 0);
  check('search: capped', searchSource([{ p: 'x', c: 'ab\n'.repeat(1000) }], 'ab', { max: 50 }).capped);

  // ---------- diff / patch ----------
  const before = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj', after = 'a\nb\nC\nd\ne\nf\ng\nh\ni\nj\nk';
  const ops = lineDiff(before, after);
  check('diff stats', diffStats(ops).added === 2 && diffStats(ops).removed === 1);
  check('diff rebuilds both sides', ops.filter((o) => o.t !== '+').map((o) => o.s).join('\n') === before && ops.filter((o) => o.t !== '-').map((o) => o.s).join('\n') === after);
  check('no changes → empty patch', unifiedDiff('x', before, before) === '');
  const patch = unifiedDiff('src/x.txt', before, after);
  check('patch has git headers + hunks', patch.startsWith('diff --git a/src/x.txt b/src/x.txt\n--- a/src/x.txt\n+++ b/src/x.txt\n@@ ') && /\n-c\n\+C\n/.test(patch));
  // git apply round-trip
  const dir = mkdtempSync(join(tmpdir(), 'codepatch-'));
  try {
    mkdirSync(join(dir, 'src')); writeFileSync(join(dir, 'src/x.txt'), before + '\n');
    const p2 = unifiedDiff('src/x.txt', before + '\n', after + '\n');
    writeFileSync(join(dir, 'p.patch'), p2);
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['apply', 'p.patch'], { cwd: dir });
    check('git apply accepts the .patch', readFileSync(join(dir, 'src/x.txt'), 'utf8') === after + '\n');
  } catch (e) { check('git apply accepts the .patch', false, String(e)); } finally { rmSync(dir, { recursive: true, force: true }); }
  const ex = buildExport({ build: 'B9', files: [{ p: 'src/x.txt', s: 1, h: 'h2', c: before }] }, [{ ...mk('d1', 'src/x.txt', 5), content: after }]);
  check('export: format, build, content, stale flag', ex.format === 'hybrd-code-drafts' && ex.sourceBuild === 'B9' && ex.files[0].content === after && ex.files[0].stale === true && /approves/.test(ex.note));
  check('patch for all drafts', buildPatch({ files: [{ p: 'src/x.txt', s: 1, h: 'h', c: before }] }, [{ ...mk('d1', 'src/x.txt', 5), content: after }]).includes('+C'));
  check('sha256Hex = SHA-256 of the UTF-8 text (same as Postgres)', (await sha256Hex('abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  check('languages', langOf('a.tsx') === 'tsx' && langOf('a.sql') === 'sql' && langOf('a.mjs') === 'js' && langOf('Makefile') === 'text');

  // ---------- demo backend (same rules as the database) ----------
  let now = Date.parse('2026-12-16T09:00:00Z');
  let saved: unknown = null;
  const a = new DemoAdmin({ load: () => null, save: () => undefined, now: () => now, codeIterations: 1000, codeSave: (s) => { saved = s; } });
  await a.signIn('moderator@demo.hybrd', 'hybrd-mod', true);
  await rejects('demo: moderators cannot see the lock status', () => a.code.status(), /owner_only/);
  await rejects('demo: moderators cannot set the lock up', () => a.code.setup('modlock', 'a long password!'), /owner_only/);
  await a.signOut(); await a.signIn('owner@demo.hybrd', 'hybrd-owner', true);
  check('demo: not configured at first', !(await a.code.status()).configured);
  check('demo: unlock before setup says not set', (await a.code.unlock('x', 'y')).ok === false);
  await rejects('demo: setup validates', () => a.code.setup('jo', 'Correct Horse Battery 9'), /code_lock_username/);
  const s = await a.code.setup('JoseCode', 'Correct Horse Battery 9');
  check('demo: setup unlocks', s.ok && s.token.length === 64);
  check('demo: the password itself is never stored', !JSON.stringify(saved).includes('Correct Horse') && JSON.stringify(saved).includes('"username":"josecode"'));
  await rejects('demo: setup only once', () => a.code.setup('other1', 'another long password'), /code_lock_exists/);
  const tok = (s as { token: string }).token;
  check('demo: drafts empty', (await a.code.drafts(tok)).length === 0);
  const bad = await a.code.save(tok, 'josecode', 'wrong password!!', { path: 'src/App.tsx', content: 'x', baseSha: 'h', baseBuild: 'B' });
  check('demo: save needs the password again', !bad.ok && bad.error === 'code_lock_bad');
  await rejects('demo: path traversal refused', () => a.code.save(tok, 'josecode', 'Correct Horse Battery 9', { path: '../x', content: 'x', baseSha: null, baseBuild: null }), /code_path/);
  const ok1 = await a.code.save(tok, 'josecode', 'Correct Horse Battery 9', { path: 'src/App.tsx', content: 'export {}', baseSha: 'h', baseBuild: 'B', note: 'first' });
  check('demo: save → draft with author', ok1.ok && ok1.draft.author?.name !== undefined && ok1.draft.status === 'draft' && ok1.draft.contentSha === await sha256Hex('export {}'));
  now += MIN;
  const ok2 = await a.code.save(tok, 'josecode', 'Correct Horse Battery 9', { path: 'src/App.tsx', content: 'export const x = 1', baseSha: 'h', baseBuild: 'B' });
  const list = await a.code.drafts(tok);
  check('demo: history newest first', list.length === 2 && ok2.ok && list[0].id === ok2.draft.id && list[0].content === undefined);
  check('demo: draft content', (await a.code.draft(tok, list[1].id)).content === 'export {}');
  const rv = await a.code.revert(tok, 'josecode', 'Correct Horse Battery 9', list[0].id);
  check('demo: revert', rv.ok && rv.draft.status === 'reverted' && !!rv.draft.revertedBy);
  check('demo: open draft falls back to the previous revision', openDrafts(await a.code.drafts(tok)).get('src/App.tsx')?.id === list[1].id);
  await rejects('demo: cannot revert twice', () => a.code.revert(tok, 'josecode', 'Correct Horse Battery 9', list[0].id), /code_not_draft/);
  // expiry
  now += 11 * MIN;
  await rejects('demo: locks after 10 idle minutes', () => a.code.drafts(tok), /code_locked/);
  const s2 = await a.code.unlock('josecode', 'Correct Horse Battery 9');
  check('demo: unlock again', s2.ok);
  const tok2 = (s2 as { token: string }).token;
  await a.code.relock(tok2);
  await rejects('demo: relock ends the session', () => a.code.drafts(tok2), /code_locked/);
  // rate limit
  for (let i = 0; i < 4; i++) await a.code.unlock('josecode', 'nope nope nope');
  const fifth = await a.code.unlock('josecode', 'nope nope nope');
  check('demo: 5th wrong try locks it', !fifth.ok && fifth.error === 'code_lock_blocked');
  const blocked = await a.code.unlock('josecode', 'Correct Horse Battery 9');
  check('demo: right password refused while locked out', !blocked.ok && blocked.error === 'code_lock_blocked');
  now += 16 * MIN;
  const s3 = await a.code.unlock('josecode', 'Correct Horse Battery 9');
  check('demo: opens again after 15 minutes', s3.ok);
  const tok3 = (s3 as { token: string }).token;
  const ch = await a.code.change(tok3, 'josecode', 'Correct Horse Battery 9', 'jmcode', 'new long password 1');
  check('demo: change credentials', ch.ok && !(await a.code.unlock('josecode', 'Correct Horse Battery 9')).ok);
  check('demo: max 60 minutes', await (async () => { const x = await a.code.unlock('jmcode', 'new long password 1'); if (!x.ok) return false; for (let i = 0; i < 7; i++) { now += 9 * MIN; try { await a.code.drafts(x.token); } catch { return i >= 6; } } return false; })());
  await a.signOut(); await a.signIn('moderator@demo.hybrd', 'hybrd-mod', true);
  await rejects('demo: a moderator holding an owner token is refused', () => a.code.drafts(tok3), /owner_only/);

  // ---------- source snapshot ----------
  check('names: .env and keys excluded', ['.env', 'src/.env.local', 'x/prod.env', 'certs/a.pem', 'a/id.key', 'src/secrets.ts', 'public/config.js', 'src/admin/demo.ts', 'src/admin/codeDemo.ts', '.git/config', 'APP-BUILDER-NOTES.md'].every((p) => !!excludedByName(p)));
  check('names: normal files kept', ['src/App.tsx', 'supabase/schema.sql', 'package.json'].every((p) => !excludedByName(p)));
  const fakeJwt = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJyb2xlIjoic2VydmljZSIsImlhdCI6MTZ9', 'abcdefghijklmnopqrstuv'].join('.');
  check('contents: JWT / keys / tokens caught', [fakeJwt, 'gh' + 'p_' + 'a'.repeat(36), 'sk_' + 'live_' + 'a'.repeat(24), '-----BEGIN ' + 'PRIVATE KEY-----', 'const password = "' + 'Q'.repeat(30) + '"', 'postgres://u:' + 'hunter22' + '@db.x:5432/p'].every((t) => !!secretIn(t)));
  check('contents: mentions of env names are fine', !secretIn("const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')") && !secretIn("password: ''"));
  const b = collectSource(new URL('..', import.meta.url).pathname.replace(/\/$/, ''), { build: 'T' });
  const paths = new Set(b.files.map((f) => f.p));
  check('snapshot: has the app source', paths.has('src/App.tsx') && paths.has('src/admin/code.tsx') && paths.has('supabase/schema.sql') && paths.has('package.json') && paths.has('vite.config.ts'));
  check('snapshot: has the migrations', [...paths].some((p) => p.startsWith('supabase/migrations/') && p.endsWith('owner_code_section.sql')));
  check('snapshot: nothing from node_modules, dist, .env, screenshots, tools/usda', ![...paths, ...b.assets.map((a) => a.p)].some((p) => /(^|\/)(node_modules|dist|screenshots|usda)\//.test(p) || /(^|\/)\.env/.test(p)));
  check('snapshot: config.js and demo logins left out', !paths.has('public/config.js') && !paths.has('src/admin/demo.ts') && !paths.has('src/admin/codeDemo.ts') && b.hidden.some((h) => h.p === 'public/config.js'));
  check('snapshot: no included file looks like it holds a secret', b.files.every((f) => !secretIn(f.c)));
  check('snapshot: no demo logins anywhere', b.files.every((f) => !/hybrd-owner|hybrd-mod\b|hybrd-athlete|@demo\.hybrd/.test(f.c)));
  check('snapshot: public media listed, not embedded', b.assets.some((a) => a.p.startsWith('public/media/')) && !paths.has('public/data/foods-usda.json'));
  check('snapshot: sha256 per file', b.files.every((f) => /^[0-9a-f]{64}$/.test(f.h)));

  // ---------- wiring ----------
  const app = src('src/admin/AdminApp.tsx'), codeUi = src('src/admin/code.tsx'), vite = src('vite.config.ts'), mig = src('supabase/migrations/20261216150000_owner_code_section.sql');
  check('route is owner-only', /path="\/code\/\*" element=\{can\(me\.role, 'code'\) \? <Code \/> : <OwnerOnly \/>\}/.test(app));
  check('nav item is owner-only', /\{ to: '\/code', label: 'Code', icon: 'code', owner: true \}/.test(app));
  check('Code page is a lazy chunk; editor is lazy too', /lazy\(\(\) => import\('\.\/code'\)/.test(app) && /lazy\(\(\) => import\('\.\/codeEditor'\)\)/.test(codeUi));
  check('token kept in memory only (no storage)', !/localStorage|sessionStorage/.test(codeUi));
  check('leaving Code relocks', /useEffect\(\(\) => \(\) => \{ const t = tok\.current; tok\.current = null; if \(t\) code\.relock\(t\)/.test(codeUi));
  check('no hard-coded lock credentials in the client', !/code_lock_setup\(|crypt\(|gen_salt/.test(codeUi) && !/setup\('[^']+', '[^']+'\)/.test(codeUi));
  check('snapshot + editor never precached', /globIgnores: \[[^\]]*'code\/\*\*', 'assets\/codeEditor-\*\.js'/.test(vite) && !/code\//.test(vite.match(/globPatterns: \[([^\]]*)\]/)?.[1] || ''));
  check('migration: owner check, bcrypt, rate limit, expiry', /staff_require\(true\)/.test(mig) && /gen_salt\('bf', 10\)/.test(mig) && /count\(\*\) >= 5/.test(mig) && /interval '10 minutes'/.test(mig) && /interval '60 minutes'/.test(mig));
  check('migration: internals not callable from the API', /revoke execute on function public\.code_lock_blocked_until[\s\S]*from public, anon, authenticated;/.test(mig));
  check('migration appended to schema.sql', src('supabase/schema.sql').includes('OWNER CODE SECTION (v1.9'));

  console.log('\n' + (n - failed) + '/' + n + ' passed');
  if (failed) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });

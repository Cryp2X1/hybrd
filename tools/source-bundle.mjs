// HYBRD Staff › Code: the read-only snapshot of the app's source that the owner browses in the console.
// Built at build time from the files on disk (so it always matches the build being deployed) and emitted as ONE lazy
// JSON file (code/hybrd-source-<hash>.json) that only the Code section fetches, after its lock is opened. It is never
// precached by the service worker (not in workbox globPatterns) and never imported by the app itself.
//
// SAFETY: only an allowlist of source folders/files is read; anything that could hold a secret is left out:
//   .env* files, dot-folders (.git…), node_modules, dist/build/out/coverage/target, screenshots, tools/usda,
//   keys/certificates, public/config.js (deployment keys), preview-only demo files (demo logins), the builder notes,
//   and any text file whose contents look like a token, JWT, private key or hard-coded password/secret.
// The repo (github.com/Cryp2X1/hybrd, branch "source") is public, so this snapshot reveals nothing new; the lock in front
// of it protects EDITING (drafts), not secrecy. Tested in tools/test-code.ts.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const ROOT_FILES = ['index.html', 'package.json', 'vite.config.ts', 'tsconfig.json', 'README.md', 'SETUP.md'];
export const ROOT_DIRS = ['src', 'supabase', 'public', 'tools'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'target', 'screenshots', 'usda', 'fixtures', 'calls-harness', 'calls-xbrowser', 'tmp']);
const TEXT_EXT = new Set(['ts', 'tsx', 'js', 'mjs', 'cjs', 'jsx', 'css', 'html', 'json', 'md', 'sql', 'sh', 'py', 'txt', 'toml', 'yml', 'yaml', 'webmanifest']);
export const MAX_TEXT = 512 * 1024;

/** Paths never included, whatever their contents. */
export function excludedByName(p) {
  const parts = p.split('/');
  const name = parts[parts.length - 1];
  if (parts.some((x) => x.startsWith('.'))) return 'hidden file or folder';
  if (/^\.?env(\.|$)/i.test(name) || /\.env(\.|$)/i.test(name)) return 'environment file';
  if (/\.(pem|key|p12|pfx|crt|cer|der|jks|keystore)$/i.test(name)) return 'key or certificate';
  if (/(secret|credential|private[-_]?key|service[-_]?account)/i.test(name)) return 'may contain a secret';
  if (p === 'public/config.js') return 'deployment config (server keys)';
  if (p === 'src/admin/demo.ts' || p === 'src/admin/codeDemo.ts') return 'preview-only demo (sample logins)';
  if (p === 'APP-BUILDER-NOTES.md' || p === 'package-lock.json') return 'not app code';
  return '';
}

// Values, not names: a file that only mentions SUPABASE_SERVICE_ROLE_KEY is fine; one that contains a key is not.
const SECRET_PATTERNS = [
  ['JWT / Supabase key', /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['Supabase secret key', /\bsb_secret_[A-Za-z0-9_-]{10,}/],
  ['GitHub token', /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/],
  ['Stripe key', /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['hard-coded secret', /\b(secret|password|passwd|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\b["']?\s*[:=]\s*["'][A-Za-z0-9+/_\-]{24,}["']/i],
  ['database URL with password', /postgres(ql)?:\/\/[^\s:@/]+:[^\s@/]{6,}@/i],
];
/** The reason a text file must be hidden because of what it contains, or ''. */
export function secretIn(text) {
  for (const [why, re] of SECRET_PATTERNS) if (re.test(text)) return why;
  return '';
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const ext = (p) => (p.includes('.') ? p.split('.').pop().toLowerCase() : '');
const KIND = (p) => (/\.(png|jpe?g|gif|webp|svg|ico|avif)$/i.test(p) ? 'image' : /\.(mp4|webm|mov)$/i.test(p) ? 'video' : /\.(mp3|wav|m4a|ogg)$/i.test(p) ? 'audio' : /\.(woff2?|ttf|otf)$/i.test(p) ? 'font' : 'binary');

function walk(root, dir, out) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(root, abs, out); continue; }
    if (e.isFile()) out.push(relative(root, abs).split(sep).join('/'));
  }
}

/** Collects the snapshot. Returns { v, build, generatedAt, files, assets, hidden }. */
export function collectSource(root, { build = '' } = {}) {
  const paths = [];
  for (const f of ROOT_FILES) { try { if (statSync(join(root, f)).isFile()) paths.push(f); } catch { /* missing */ } }
  for (const d of ROOT_DIRS) { try { if (statSync(join(root, d)).isDirectory()) walk(root, join(root, d), paths); } catch { /* missing */ } }
  // tools/: scripts + SQL tests only (no fixtures, data dumps or harness binaries).
  const keep = paths.filter((p) => !p.startsWith('tools/') || /^tools\/[^/]+\.(ts|mjs|sh|py)$/.test(p) || /^tools\/sql\/[^/]+\.sql$/.test(p));
  const files = [], assets = [], hidden = [];
  for (const p of keep.sort()) {
    const why = excludedByName(p);
    if (why) { hidden.push({ p, why }); continue; }
    const buf = readFileSync(join(root, p));
    const isPublicData = p.startsWith('public/') && ext(p) !== 'txt' && ext(p) !== 'webmanifest';
    if (!TEXT_EXT.has(ext(p)) || isPublicData) { assets.push({ p, s: buf.length, h: sha256(buf), k: KIND(p) }); continue; }
    if (buf.length > MAX_TEXT) { assets.push({ p, s: buf.length, h: sha256(buf), k: 'large' }); continue; }
    const text = buf.toString('utf8');
    const secret = secretIn(text);
    if (secret) { hidden.push({ p, why: 'contents look like a ' + secret }); continue; }
    // Production builds ship no demo logins (see AdminApp demoAllowed); test/preview scripts that type them stay out too.
    if (/@demo\.hybrd|hybrd-(owner|mod|athlete)\b/.test(text)) { hidden.push({ p, why: 'preview-only demo logins' }); continue; }
    files.push({ p, s: buf.length, h: sha256(buf), c: text });
  }
  return { v: 1, build, generatedAt: new Date().toISOString(), files, assets, hidden };
}

/** Vite plugin: virtual:hybrd-source exports the URL of the snapshot (built: an emitted file; dev: served on the fly). */
export function hybrdSourcePlugin({ root = process.cwd(), base = '/' } = {}) {
  const ID = 'virtual:hybrd-source', RID = '\0' + ID;
  let isBuild = false, cached = null;
  const buildLabel = () => { try { return readFileSync(join(root, 'src/lib/version.ts'), 'utf8').match(/export const APP_BUILD = '([^']+)'/)?.[1] || ''; } catch { return ''; } };
  const make = () => { const b = collectSource(root, { build: buildLabel() }); const json = JSON.stringify(b); return { json, name: 'code/hybrd-source-' + sha256(json).slice(0, 12) + '.json', bundle: b }; };
  return {
    name: 'hybrd-source',
    configResolved(c) { isBuild = c.command === 'build'; base = c.base || base; },
    resolveId(id) { return id === ID ? RID : null; },
    load(id) {
      if (id !== RID) return null;
      if (!isBuild) return 'export default ' + JSON.stringify(base + '@hybrd-source.json') + ';';
      cached = make();
      return 'export default ' + JSON.stringify(base + cached.name) + ';';
    },
    generateBundle() {
      if (!cached) return;
      this.emitFile({ type: 'asset', fileName: cached.name, source: cached.json });
      const b = cached.bundle;
      console.log('hybrd-source: ' + b.files.length + ' source files, ' + b.assets.length + ' assets listed, ' + b.hidden.length + ' hidden → ' + cached.name + ' (' + Math.round(cached.json.length / 1024) + ' KB)');
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.endsWith('@hybrd-source.json')) return next();
        res.setHeader('Content-Type', 'application/json'); res.end(make().json);
      });
    },
  };
}

// HYBRD Staff › Code (owner only): pure types and helpers shared by the live backend (code_* RPCs, supabase/migrations/
// 20261216150000_owner_code_section.sql), the preview demo (./codeDemo.ts) and the UI (./code.tsx). Tested in tools/test-code.ts.
// The database enforces the lock again; these copies only decide what the console shows.

// ---------- source snapshot (tools/source-bundle.mjs) ----------
export interface SrcFile { p: string; s: number; h: string; c: string }
export interface SrcAsset { p: string; s: number; h: string; k: 'image' | 'video' | 'audio' | 'font' | 'binary' | 'large' }
export interface SourceBundle { v: 1; build: string; generatedAt: string; files: SrcFile[]; assets: SrcAsset[]; hidden: { p: string; why: string }[] }

// ---------- lock ----------
export const LOCK_IDLE_MIN = 10;
export const LOCK_MAX_MIN = 60;
export const LOCK_TRIES = 5;
export interface LockStatus { configured: boolean; lockedUntil: number | null; unlocked: boolean; idleMinutes: number; maxMinutes: number }
export type LockFail = { ok: false; error: 'code_lock_bad' | 'code_lock_blocked' | 'code_lock_not_set'; attemptsLeft?: number; lockedUntil?: number | null };
export type Unlocked = { ok: true; token: string; idleExpiresAt: number; expiresAt: number };
export type UnlockResult = Unlocked | LockFail;
export type DraftResult = { ok: true; draft: Draft } | LockFail;

/** Mirrors code_lock_validate(): the username/password rules for the Code lock. Returns the problem, or null. */
export function validateLock(username: string, password: string, confirm?: string): string | null {
  const un = username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(un)) return 'Choose a username of 3 to 40 letters, numbers, dots, dashes or underscores.';
  if (password.length < 12) return 'Use a password of at least 12 characters.';
  if (password.length > 200) return 'That password is too long (200 characters at most).';
  if (password.toLowerCase().includes(un)) return 'The password can’t contain the username.';
  if (confirm !== undefined && confirm !== password) return 'The two passwords don’t match.';
  return null;
}
/** A rough strength hint for the setup form (length + variety). 0 weak … 3 strong. */
export function passwordStrength(pw: string): 0 | 1 | 2 | 3 {
  if (pw.length < 12) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length >= 20 || (pw.length >= 14 && kinds >= 3)) return 3;
  return kinds >= 2 ? 2 : 1;
}
/** Words for a failed unlock / save. */
export function lockFailText(r: LockFail, now = Date.now()): string {
  if (r.error === 'code_lock_not_set') return 'The Code lock isn’t set up yet.';
  if (r.error === 'code_lock_blocked') {
    const mins = r.lockedUntil ? Math.max(1, Math.ceil((r.lockedUntil - now) / 60_000)) : 15;
    return 'Too many wrong tries. The Code lock is closed for ' + mins + ' more minute' + (mins === 1 ? '' : 's') + '.';
  }
  const left = r.attemptsLeft;
  return 'Username or password is incorrect.' + (left !== undefined && left <= 3 ? ' ' + left + ' tr' + (left === 1 ? 'y' : 'ies') + ' left before a 15-minute lockout.' : '');
}
/** Server error codes from the code_* RPCs → words. Falls back to the staff console's own wording. */
export function codeErrorText(e: unknown): string {
  const m = (e as { message?: string })?.message || String(e);
  if (/code_locked/.test(m)) return 'The Code section locked itself. Unlock it again.';
  if (/code_lock_exists/.test(m)) return 'The Code lock is already set up. Unlock it with its username and password.';
  if (/code_path/.test(m)) return 'That file path isn’t allowed.';
  if (/code_size/.test(m)) return 'Files can be at most 600 KB.';
  if (/code_note/.test(m)) return 'Keep the note under 300 characters.';
  if (/code_not_draft/.test(m)) return 'Only an open draft can be reverted.';
  if (/code_lock_(username|password)/.test(m)) return m.replace(/^.*code_lock_(username|password): /, '').replace(/^./, (c) => c.toUpperCase()) + '.';
  if (/(function|Could not find).*\bcode_[a-z_]+/i.test(m)) return 'The Code section isn’t installed on the server yet (its database update hasn’t been applied). Nothing was changed.';
  return '';
}

// ---------- drafts ----------
export type DraftStatus = 'draft' | 'reverted' | 'deployed';
export interface DraftPerson { id: string; name: string; username?: string | null }
export interface Draft {
  id: string; path: string; baseSha: string | null; baseBuild: string | null; contentSha: string; size: number; note: string | null;
  author: DraftPerson | null; createdAt: number; status: DraftStatus; revertedBy: DraftPerson | null; revertedAt: number | null; deployedAt: number | null;
  content?: string;
}
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ts = (v: unknown) => (v ? Date.parse(String(v)) : null);
const person = (p: J | null | undefined): DraftPerson | null => (p ? { id: p.id, name: p.name, username: p.username ?? null } : null);
export const mapDraft = (j: J): Draft => ({
  id: j.id, path: j.path, baseSha: j.base_sha ?? null, baseBuild: j.base_build ?? null, contentSha: j.content_sha, size: Number(j.size) || 0, note: j.note ?? null,
  author: person(j.author), createdAt: ts(j.created_at) || 0, status: j.status, revertedBy: person(j.reverted_by), revertedAt: ts(j.reverted_at), deployedAt: ts(j.deployed_at),
  ...(typeof j.content === 'string' ? { content: j.content } : {}),
});
export function mapLockFail(j: J): LockFail {
  return { ok: false, error: j.error, attemptsLeft: j.attempts_left ?? undefined, lockedUntil: ts(j.locked_until) };
}
export function mapUnlock(j: J): UnlockResult {
  if (!j?.ok) return mapLockFail(j || {});
  return { ok: true, token: j.token, idleExpiresAt: ts(j.idle_expires_at) || 0, expiresAt: ts(j.expires_at) || 0 };
}
export const mapStatus = (j: J): LockStatus => ({ configured: !!j.configured, lockedUntil: ts(j.locked_until), unlocked: !!j.unlocked, idleMinutes: Number(j.idle_minutes) || LOCK_IDLE_MIN, maxMinutes: Number(j.max_minutes) || LOCK_MAX_MIN });

/** The newest open draft of each file (what "the draft" of a file means in the browser). */
export function openDrafts(drafts: Draft[]): Map<string, Draft> {
  const m = new Map<string, Draft>();
  for (const d of [...drafts].sort((a, b) => b.createdAt - a.createdAt)) if (d.status === 'draft' && !m.has(d.path)) m.set(d.path, d);
  return m;
}
/** A draft is out of date when the file in this build is no longer the one the draft was based on. */
export const draftStale = (d: Pick<Draft, 'baseSha'>, current: Pick<SrcFile, 'h'> | undefined) => !!current && !!d.baseSha && d.baseSha !== current.h;

export const CODE_PATH_RE = /^[A-Za-z0-9_@+-][A-Za-z0-9._@+/ -]*$/;
/** Mirrors the path check in code_draft_save(). */
export function pathAllowed(p: string): boolean {
  return CODE_PATH_RE.test(p) && p.length <= 300 && !/(^|\/)\.\.?(\/|$)/.test(p) && !p.includes('//') && !/(^|\/)\.env/i.test(p) && !/(^|\/)(node_modules|dist|\.git)(\/|$)/.test(p);
}
export const MAX_DRAFT_BYTES = 600_000;
export const byteLength = (s: string) => new TextEncoder().encode(s).length;
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- tree, search ----------
export interface TreeNode { name: string; path: string; dir: boolean; children: TreeNode[]; size?: number; asset?: SrcAsset['k'] }
/** Folders first, then files, each alphabetical. */
export function buildTree(items: { p: string; s?: number; k?: SrcAsset['k'] }[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', dir: true, children: [] };
  for (const it of items) {
    const parts = it.p.split('/');
    let cur = root;
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join('/');
      const last = i === parts.length - 1;
      let next = cur.children.find((c) => c.name === name && c.dir === !last);
      if (!next) { next = { name, path, dir: !last, children: [], ...(last ? { size: it.s, asset: it.k } : {}) }; cur.children.push(next); }
      cur = next;
    });
  }
  const sort = (n: TreeNode) => { n.children.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1)); n.children.forEach(sort); };
  sort(root);
  return root.children;
}
export interface SearchHit { p: string; line: number; col: number; text: string }
/** Plain-text search across every file (not regex). Caps the number of hits so huge queries stay fast. */
export function searchSource(files: Pick<SrcFile, 'p' | 'c'>[], q: string, o: { caseSensitive?: boolean; max?: number } = {}): { hits: SearchHit[]; files: number; capped: boolean } {
  const query = o.caseSensitive ? q : q.toLowerCase();
  const max = o.max ?? 400;
  const hits: SearchHit[] = [];
  let nf = 0;
  if (query.length < 2) return { hits, files: 0, capped: false };
  for (const f of files) {
    const hay = o.caseSensitive ? f.c : f.c.toLowerCase();
    if (!hay.includes(query)) continue;
    nf++;
    const lines = f.c.split('\n');
    const lower = o.caseSensitive ? lines : hay.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const col = lower[i].indexOf(query);
      if (col < 0) continue;
      if (hits.length >= max) return { hits, files: nf, capped: true };
      hits.push({ p: f.p, line: i + 1, col, text: lines[i].length > 240 ? lines[i].slice(Math.max(0, col - 80), col + 160) : lines[i] });
    }
  }
  return { hits, files: nf, capped: false };
}

// ---------- diff ----------
export type DiffOp = { t: ' ' | '+' | '-'; s: string; a?: number; b?: number };
/** Line diff (LCS on the changed middle; common head/tail trimmed first so typical edits are cheap). */
export function lineDiff(a: string, b: string): DiffOp[] {
  const A = a.split('\n'), B = b.split('\n');
  let h = 0; while (h < A.length && h < B.length && A[h] === B[h]) h++;
  let t = 0; while (t < A.length - h && t < B.length - h && A[A.length - 1 - t] === B[B.length - 1 - t]) t++;
  const a1 = A.slice(h, A.length - t), b1 = B.slice(h, B.length - t);
  const ops: DiffOp[] = [];
  for (let i = 0; i < h; i++) ops.push({ t: ' ', s: A[i], a: i + 1, b: i + 1 });
  const n = a1.length, m = b1.length;
  if (n * m > 4_000_000) { // too big to align: show as replace
    a1.forEach((s, i) => ops.push({ t: '-', s, a: h + i + 1 }));
    b1.forEach((s, i) => ops.push({ t: '+', s, b: h + i + 1 }));
  } else {
    const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a1[i] === b1[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a1[i] === b1[j]) { ops.push({ t: ' ', s: a1[i], a: h + i + 1, b: h + j + 1 }); i++; j++; }
      else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { ops.push({ t: '-', s: a1[i], a: h + i + 1 }); i++; }
      else { ops.push({ t: '+', s: b1[j], b: h + j + 1 }); j++; }
    }
  }
  for (let k = 0; k < t; k++) { const ai = A.length - t + k, bi = B.length - t + k; ops.push({ t: ' ', s: A[ai], a: ai + 1, b: bi + 1 }); }
  return ops;
}
export const diffStats = (ops: DiffOp[]) => ({ added: ops.filter((o) => o.t === '+').length, removed: ops.filter((o) => o.t === '-').length });
/** Groups a diff into hunks with "ctx" unchanged lines around each change (what the diff view and the .patch show). */
export function hunks(ops: DiffOp[], ctx = 3): { aStart: number; aLen: number; bStart: number; bLen: number; ops: DiffOp[] }[] {
  const out: { aStart: number; aLen: number; bStart: number; bLen: number; ops: DiffOp[] }[] = [];
  const changed = ops.map((o, i) => (o.t !== ' ' ? i : -1)).filter((i) => i >= 0);
  if (!changed.length) return out;
  let s = Math.max(0, changed[0] - ctx), e = Math.min(ops.length - 1, changed[0] + ctx);
  const flush = () => {
    const part = ops.slice(s, e + 1);
    const firstA = part.find((o) => o.a !== undefined)?.a, firstB = part.find((o) => o.b !== undefined)?.b;
    const aLen = part.filter((o) => o.t !== '+').length, bLen = part.filter((o) => o.t !== '-').length;
    out.push({ aStart: aLen ? firstA ?? 0 : Math.max(0, (firstA ?? 1) - 1), aLen, bStart: bLen ? firstB ?? 0 : Math.max(0, (firstB ?? 1) - 1), bLen, ops: part });
  };
  for (const c of changed.slice(1)) {
    if (c - ctx <= e + 1) e = Math.min(ops.length - 1, c + ctx);
    else { flush(); s = Math.max(0, c - ctx); e = Math.min(ops.length - 1, c + ctx); }
  }
  flush();
  return out;
}
/** A git-style unified diff for one file (apply with "git apply" from the app folder). Handles a missing final newline. */
export function unifiedDiff(path: string, before: string, after: string): string {
  const NL = '\u0000'; // marks a last line that has no newline, so "x" and "x\n" never count as the same line
  const prep = (s: string) => { const nl = s.endsWith('\n'); const body = nl ? s.slice(0, -1) : s; return s === '' ? '' : nl ? body : body + NL; };
  const hs = hunks(lineDiff(prep(before), prep(after)));
  if (!hs.length || before === after) return '';
  const lines = ['diff --git a/' + path + ' b/' + path, '--- a/' + path, '+++ b/' + path];
  for (const h of hs) {
    lines.push('@@ -' + h.aStart + (h.aLen === 1 ? '' : ',' + h.aLen) + ' +' + h.bStart + (h.bLen === 1 ? '' : ',' + h.bLen) + ' @@');
    for (const o of h.ops) {
      if (o.s.endsWith(NL)) { lines.push(o.t + o.s.slice(0, -1)); lines.push('\\ No newline at end of file'); }
      else lines.push(o.t + o.s);
    }
  }
  return lines.join('\n') + '\n';
}

// ---------- export ----------
export interface DraftExport {
  format: 'hybrd-code-drafts'; v: 1; exportedAt: string; sourceBuild: string;
  note: string;
  files: { draftId: string; path: string; baseSha: string | null; baseBuild: string | null; contentSha: string; savedBy: string | null; savedAt: string; note: string | null; stale: boolean; content: string }[];
}
export function buildExport(bundle: Pick<SourceBundle, 'build' | 'files'>, drafts: (Draft & { content: string })[], now = new Date()): DraftExport {
  const byPath = new Map(bundle.files.map((f) => [f.p, f]));
  return {
    format: 'hybrd-code-drafts', v: 1, exportedAt: now.toISOString(), sourceBuild: bundle.build,
    note: 'Draft changes from HYBRD Staff › Code. Not live. Apply with: node tools/apply-code-drafts.mjs <this file> (dry run), then --write, then build and deploy only after Jose approves.',
    files: drafts.map((d) => ({ draftId: d.id, path: d.path, baseSha: d.baseSha, baseBuild: d.baseBuild, contentSha: d.contentSha, savedBy: d.author?.name || null, savedAt: new Date(d.createdAt).toISOString(), note: d.note, stale: draftStale(d, byPath.get(d.path)), content: d.content })),
  };
}
export function buildPatch(bundle: Pick<SourceBundle, 'files'>, drafts: (Draft & { content: string })[]): string {
  const byPath = new Map(bundle.files.map((f) => [f.p, f.c]));
  return drafts.map((d) => unifiedDiff(d.path, byPath.get(d.path) ?? '', d.content)).filter(Boolean).join('');
}

// ---------- display ----------
export const fmtBytes = (n: number) => (n < 1024 ? n + ' B' : n < 1024 * 1024 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB');
export function langOf(p: string): 'ts' | 'tsx' | 'js' | 'jsx' | 'css' | 'html' | 'json' | 'md' | 'sql' | 'text' {
  const e = (p.split('.').pop() || '').toLowerCase();
  if (e === 'ts' || e === 'mts' || e === 'cts') return 'ts';
  if (e === 'tsx') return 'tsx';
  if (e === 'js' || e === 'mjs' || e === 'cjs') return 'js';
  if (e === 'jsx') return 'jsx';
  if (e === 'css') return 'css';
  if (e === 'html' || e === 'svg') return 'html';
  if (e === 'json' || e === 'webmanifest') return 'json';
  if (e === 'md') return 'md';
  if (e === 'sql') return 'sql';
  return 'text';
}
export const DRAFT_STATUS_LABEL: Record<DraftStatus, string> = { draft: 'Draft', reverted: 'Reverted', deployed: 'Deployed' };

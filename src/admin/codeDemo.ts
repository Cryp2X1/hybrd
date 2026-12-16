// PREVIEW-ONLY demo of the Code lock + drafts (compiled in only with VITE_ADMIN_DEMO=1, never in production; the
// source snapshot leaves this file out). It mirrors the database rules in 20261216150000_owner_code_section.sql:
// owner-only, a lock the owner sets up first (PBKDF2 hash on this device, never the password itself), 5 wrong tries in
// 15 minutes → 15-minute lockout, sessions that end after 10 idle minutes / 60 minutes, and save/revert needing the
// username + password again. Everything lives on this device only.
import type { CodeBackend } from './api';
import { LOCK_IDLE_MIN, LOCK_MAX_MIN, LOCK_TRIES, sha256Hex, validateLock, pathAllowed, MAX_DRAFT_BYTES, byteLength, type Draft, type DraftPerson, type DraftResult, type LockFail, type LockStatus, type UnlockResult } from './codeCore';
import type { StaffRole } from './core';

export interface CodeDemoState { v: 1; lock: { username: string; salt: string; hash: string; createdBy: string } | null; attempts: { userId: string; ok: boolean; at: number }[]; sessions: { tokenHash: string; userId: string; createdAt: number; lastSeen: number; endedAt: number | null }[]; drafts: (Draft & { content: string; authorId: string | null; revertedById: string | null })[] }
export interface CodeDemoDeps { who(): { userId: string; role: StaffRole }; person(id: string | null): DraftPerson | null; load?(): CodeDemoState | null; save?(s: CodeDemoState): void; now?(): number; iterations?: number }
const MIN = 60_000;
const fail = (code: string, msg: string) => Object.assign(new Error(code + ': ' + msg), { code });
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
async function pbkdf2(password: string, salt: string, iterations: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations }, key, 256);
  return hex(new Uint8Array(bits));
}
const eq = (a: string, b: string) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };

export class DemoCode implements CodeBackend {
  private s: CodeDemoState;
  private d: CodeDemoDeps;
  private now: () => number;
  constructor(deps: CodeDemoDeps) { this.d = deps; this.now = deps.now || Date.now; this.s = deps.load?.() || { v: 1, lock: null, attempts: [], sessions: [], drafts: [] }; }
  private commit() { this.d.save?.(this.s); }
  private owner() { const m = this.d.who(); if (m.role !== 'owner') throw fail('owner_only', 'only an owner can do this'); return m.userId; }
  private blockedUntil(u: string): number | null {
    const t = this.now();
    const mine = this.s.attempts.filter((a) => a.userId === u && !a.ok && a.at > t - 15 * MIN);
    const all = this.s.attempts.filter((a) => !a.ok && a.at > t - 15 * MIN);
    const day = this.s.attempts.filter((a) => a.userId === u && !a.ok && a.at > t - 24 * 60 * MIN);
    const c = [mine.length >= LOCK_TRIES ? Math.max(...mine.map((a) => a.at)) + 15 * MIN : 0, all.length >= 10 ? Math.max(...all.map((a) => a.at)) + 15 * MIN : 0, day.length >= 15 ? Math.max(...day.map((a) => a.at)) + 60 * MIN : 0];
    const b = Math.max(...c);
    return b > t ? b : null;
  }
  private async verify(u: string, username: string, password: string): Promise<{ ok: true } | LockFail> {
    const l = this.s.lock;
    if (!l) return { ok: false, error: 'code_lock_not_set' };
    const b = this.blockedUntil(u);
    if (b) return { ok: false, error: 'code_lock_blocked', lockedUntil: b, attemptsLeft: 0 };
    const good = eq(await pbkdf2(password, l.salt, this.d.iterations || 150_000), l.hash) && username.trim().toLowerCase() === l.username;
    this.s.attempts.push({ userId: u, ok: good, at: this.now() }); this.s.attempts = this.s.attempts.slice(-200); this.commit();
    if (good) return { ok: true };
    const b2 = this.blockedUntil(u);
    const fails = this.s.attempts.filter((a) => a.userId === u && !a.ok && a.at > this.now() - 15 * MIN).length;
    return b2 ? { ok: false, error: 'code_lock_blocked', lockedUntil: b2, attemptsLeft: 0 } : { ok: false, error: 'code_lock_bad', attemptsLeft: Math.max(0, LOCK_TRIES - fails) };
  }
  private async session(u: string): Promise<UnlockResult> {
    const t = this.now();
    this.s.sessions.forEach((x) => { if (x.userId === u && !x.endedAt) x.endedAt = t; });
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    this.s.sessions = [...this.s.sessions.filter((x) => (x.endedAt || x.createdAt + LOCK_MAX_MIN * MIN) > t - 7 * 24 * 60 * MIN), { tokenHash: await sha256Hex(token), userId: u, createdAt: t, lastSeen: t, endedAt: null }];
    this.commit();
    return { ok: true, token, idleExpiresAt: t + LOCK_IDLE_MIN * MIN, expiresAt: t + LOCK_MAX_MIN * MIN };
  }
  private async need(token: string | null | undefined): Promise<string> {
    const u = this.owner();
    const h = await sha256Hex(token || '');
    const x = this.s.sessions.find((y) => y.tokenHash === h);
    const t = this.now();
    if (!x || x.userId !== u || x.endedAt || x.createdAt + LOCK_MAX_MIN * MIN <= t || x.lastSeen < t - LOCK_IDLE_MIN * MIN) throw fail('code_locked', 'the Code section locked itself, unlock it again');
    x.lastSeen = t; this.commit();
    return u;
  }
  private out(d: CodeDemoState['drafts'][number], withContent = false): Draft {
    const { content, authorId, revertedById, ...rest } = d;
    return { ...rest, author: this.d.person(authorId), revertedBy: this.d.person(revertedById), ...(withContent ? { content } : {}) };
  }

  async status(token?: string | null): Promise<LockStatus> {
    const u = this.owner();
    let unlocked = false;
    if (token) { const h = await sha256Hex(token); const x = this.s.sessions.find((y) => y.tokenHash === h); const t = this.now(); unlocked = !!x && x.userId === u && !x.endedAt && x.createdAt + LOCK_MAX_MIN * MIN > t && x.lastSeen > t - LOCK_IDLE_MIN * MIN; }
    return { configured: !!this.s.lock, lockedUntil: this.blockedUntil(u), unlocked, idleMinutes: LOCK_IDLE_MIN, maxMinutes: LOCK_MAX_MIN };
  }
  async setup(username: string, password: string): Promise<UnlockResult> {
    const u = this.owner();
    const bad = validateLock(username, password);
    if (bad) throw fail(/username/i.test(bad) ? 'code_lock_username' : 'code_lock_password', bad.replace(/\.$/, ''));
    if (this.s.lock) throw fail('code_lock_exists', 'the Code lock is already set up');
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    this.s.lock = { username: username.trim().toLowerCase(), salt, hash: await pbkdf2(password, salt, this.d.iterations || 150_000), createdBy: u };
    this.s.attempts.push({ userId: u, ok: true, at: this.now() });
    this.commit();
    return this.session(u);
  }
  async unlock(username: string, password: string): Promise<UnlockResult> {
    const u = this.owner();
    const r = await this.verify(u, username, password);
    return r.ok ? this.session(u) : r;
  }
  async relock(token: string): Promise<void> {
    const u = this.owner(); const h = await sha256Hex(token || '');
    this.s.sessions.forEach((x) => { if (x.tokenHash === h && x.userId === u && !x.endedAt) x.endedAt = this.now(); });
    this.commit();
  }
  async change(token: string, username: string, password: string, newUsername: string, newPassword: string): Promise<{ ok: true } | LockFail> {
    const u = await this.need(token);
    const bad = validateLock(newUsername, newPassword);
    if (bad) throw fail(/username/i.test(bad) ? 'code_lock_username' : 'code_lock_password', bad.replace(/\.$/, ''));
    const r = await this.verify(u, username, password);
    if (!r.ok) return r;
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    this.s.lock = { username: newUsername.trim().toLowerCase(), salt, hash: await pbkdf2(newPassword, salt, this.d.iterations || 150_000), createdBy: this.s.lock!.createdBy };
    const h = await sha256Hex(token);
    this.s.sessions.forEach((x) => { if (x.tokenHash !== h && !x.endedAt) x.endedAt = this.now(); });
    this.commit();
    return { ok: true };
  }
  async drafts(token: string): Promise<Draft[]> {
    await this.need(token);
    return [...this.s.drafts].sort((a, b) => b.createdAt - a.createdAt).map((d) => this.out(d));
  }
  async draft(token: string, id: string): Promise<Draft & { content: string }> {
    await this.need(token);
    const d = this.s.drafts.find((x) => x.id === id);
    if (!d) throw fail('admin_not_found', 'draft not found');
    return this.out(d, true) as Draft & { content: string };
  }
  async save(token: string, username: string, password: string, i: { path: string; content: string; baseSha: string | null; baseBuild: string | null; note?: string }): Promise<DraftResult> {
    const u = await this.need(token);
    const p = i.path.trim();
    if (!pathAllowed(p)) throw fail('code_path', 'that file path isn’t allowed');
    if (byteLength(i.content) > MAX_DRAFT_BYTES) throw fail('code_size', 'files can be at most 600 KB');
    if ((i.note || '').length > 300) throw fail('code_note', 'keep the note under 300 characters');
    const r = await this.verify(u, username, password);
    if (!r.ok) return r;
    const t = this.now();
    const d: CodeDemoState['drafts'][number] = { id: 'dr-' + t.toString(36) + '-' + Math.random().toString(36).slice(2, 6), path: p, baseSha: i.baseSha, baseBuild: i.baseBuild, contentSha: await sha256Hex(i.content), size: byteLength(i.content), note: i.note?.trim() || null,
      author: null, createdAt: t, status: 'draft', revertedBy: null, revertedAt: null, deployedAt: null, content: i.content, authorId: u, revertedById: null };
    this.s.drafts.push(d); this.commit();
    return { ok: true, draft: this.out(d) };
  }
  async revert(token: string, username: string, password: string, id: string): Promise<DraftResult> {
    const u = await this.need(token);
    const d = this.s.drafts.find((x) => x.id === id);
    if (!d) throw fail('admin_not_found', 'draft not found');
    if (d.status !== 'draft') throw fail('code_not_draft', 'only an open draft can be reverted');
    const r = await this.verify(u, username, password);
    if (!r.ok) return r;
    d.status = 'reverted'; d.revertedById = u; d.revertedAt = this.now(); this.commit();
    return { ok: true, draft: this.out(d) };
  }
  /** Demo only: wipe the lock and drafts on this device. */
  reset() { this.s = { v: 1, lock: null, attempts: [], sessions: [], drafts: [] }; this.commit(); }
}

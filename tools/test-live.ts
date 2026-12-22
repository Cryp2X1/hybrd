// Unit & compliance tests for HYBRD Social Go Live (src/lib/live.ts + src/live.css).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canAcceptViewer,
  canViewStream,
  checkCommentRate,
  checkReactionRate,
  effectiveLiveVisibility,
  formatLiveDuration,
  isStreamActive,
  isValidReactionEmoji,
  LIVE_COMMENT_MAX,
  LIVE_COMMENT_RATE,
  LIVE_REACTIONS,
  LIVE_STALE_MS,
  LIVE_TITLE_MAX,
  liveConnectionMessage,
  MAX_LIVE_VIEWERS,
  sanitizeLiveComment,
  sanitizeLiveTitle,
} from '../src/lib/live.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log('ok -', name);
}

test('MAX_LIVE_VIEWERS defaults to 8 and enforces cap', () => {
  assert.equal(MAX_LIVE_VIEWERS, 8);
  assert.equal(canAcceptViewer(0), true);
  assert.equal(canAcceptViewer(7), true);
  assert.equal(canAcceptViewer(8), false);
  assert.equal(canAcceptViewer(12), false);
  assert.equal(canAcceptViewer(3, 4), true);
  assert.equal(canAcceptViewer(4, 4), false);
});

test('heartbeat staleness treats >90s streams as inactive', () => {
  const now = 1_700_000_000_000;
  assert.equal(isStreamActive({ status: 'live', lastHeartbeatAt: now - 10_000 }, now), true);
  assert.equal(isStreamActive({ status: 'live', lastHeartbeatAt: now - LIVE_STALE_MS }, now), true);
  assert.equal(isStreamActive({ status: 'live', lastHeartbeatAt: now - LIVE_STALE_MS - 1 }, now), false);
  assert.equal(isStreamActive({ status: 'ended', lastHeartbeatAt: now }, now), false);
});

test('title and comment sanitization strips control chars and clamps length', () => {
  assert.equal(sanitizeLiveTitle('  Morning\u0007   HYROX\n sleds  '), 'Morning HYROX sleds');
  assert.equal(sanitizeLiveTitle('a'.repeat(200)).length, LIVE_TITLE_MAX);
  assert.equal(sanitizeLiveComment('\u0000Let\u001f go!!   '), 'Let go!!');
  assert.equal(sanitizeLiveComment('x'.repeat(500)).length, LIVE_COMMENT_MAX);
});

test('comment and reaction sliding-window rate limits', () => {
  const now = 1_700_000_000_000;
  const times = Array.from({ length: LIVE_COMMENT_RATE.max }, (_, i) => now - i * 500);
  const blocked = checkCommentRate(times, now);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryInMs > 0);
  // Once window passes, allowed again
  const allowed = checkCommentRate(times, now + LIVE_COMMENT_RATE.windowMs + 50);
  assert.equal(allowed.ok, true);

  const rTimes = Array.from({ length: 12 }, (_, i) => now - i * 200);
  assert.equal(checkReactionRate(rTimes, now).ok, false);
  assert.equal(checkReactionRate(rTimes.slice(0, 5), now).ok, true);
});

test('visibility rules enforce friends, public, blocks, hidden host, minor privacy, and staff override', () => {
  const now = 1_700_000_000_000;
  const friendsStream = { hostId: 'host', visibility: 'friends' as const, status: 'live' as const, lastHeartbeatAt: now };
  const publicStream = { hostId: 'host', visibility: 'public' as const, status: 'live' as const, lastHeartbeatAt: now };
  const staleStream = { hostId: 'host', visibility: 'public' as const, status: 'live' as const, lastHeartbeatAt: now - 120_000 };

  // Host always sees own stream
  assert.equal(canViewStream(friendsStream, { me: 'host', friends: new Set(), blocked: new Set() }, now), true);
  // Friend sees friends-only stream
  assert.equal(canViewStream(friendsStream, { me: 'v1', friends: new Set(['host']), blocked: new Set() }, now), true);
  // Stranger cannot see friends-only stream
  assert.equal(canViewStream(friendsStream, { me: 'v2', friends: new Set(), blocked: new Set() }, now), false);
  // Stranger sees public stream from public adult host
  assert.equal(canViewStream(publicStream, { me: 'v2', friends: new Set(), blocked: new Set(), hostPrivacy: 'public' }, now), true);
  // Blocked user cannot see even public stream
  assert.equal(canViewStream(publicStream, { me: 'v2', friends: new Set(['host']), blocked: new Set(['host']) }, now), false);
  // Hidden/banned host is hidden from viewers
  assert.equal(canViewStream(publicStream, { me: 'v2', friends: new Set(['host']), blocked: new Set(), hostHidden: true }, now), false);
  // Minor host cannot broadcast publicly
  assert.equal(effectiveLiveVisibility('public', true), 'friends');
  assert.equal(canViewStream(publicStream, { me: 'v2', friends: new Set(), blocked: new Set(), hostIsMinor: true }, now), false);
  // Stale stream is hidden even from friends
  assert.equal(canViewStream(staleStream, { me: 'v1', friends: new Set(['host']), blocked: new Set() }, now), false);
  // Staff can inspect active stream for safety
  assert.equal(canViewStream(friendsStream, { me: 'mod', friends: new Set(), blocked: new Set(), isStaff: true }, now), true);
});

test('duration formatting and polite connection messages', () => {
  const start = 1_700_000_000_000;
  assert.equal(formatLiveDuration(start, start + 65_000), '01:05');
  assert.equal(formatLiveDuration(start, start + 3_661_000), '1:01:01');
  assert.match(liveConnectionMessage('full', 8) || '', /full.*8/i);
  assert.match(liveConnectionMessage('network_blocked') || '', /firewall|network/i);
  assert.equal(liveConnectionMessage('live'), null);
  assert.equal(LIVE_REACTIONS.every((e) => isValidReactionEmoji(e)), true);
  assert.equal(isValidReactionEmoji('💩'), false);
});

test('live.css respects prefers-reduced-motion and HYBRD theme tokens', () => {
  const css = fs.readFileSync(path.resolve('src/live.css'), 'utf8');
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /font-variant-numeric:\s*tabular-nums/);
  assert.match(css, /var\(--y\)/);
  assert.match(css, /var\(--bg\)/);
  assert.match(css, /var\(--fg\)/);
});


test('liveSupabase queries real social_profiles columns (avatar_path, is_verified) and signs avatars', () => {
  const src = fs.readFileSync(path.resolve('src/lib/liveSupabase.ts'), 'utf8');
  assert.match(src, /avatar_path/);
  assert.match(src, /is_verified/);
  assert.doesNotMatch(src, /select\([^)]*\bavatar_url\b/);
  assert.match(src, /createSignedUrls/);
});

test('liveP2pTransport authenticates Realtime before private channel subscribe, cleans up failed channels, and retries join', () => {
  const src = fs.readFileSync(path.resolve('src/lib/liveP2pTransport.ts'), 'utf8');
  assert.match(src, /realtime\.setAuth/);
  assert.match(src, /removeChannel\(ch\)/);
  assert.match(src, /joinRetryTimer/);
});

test('LiveStream sets iOS Safari playsinline attributes and keeps stable transport effect deps', () => {
  const src = fs.readFileSync(path.resolve('src/components/LiveStream.tsx'), 'utf8');
  assert.match(src, /webkit-playsinline/);
  assert.match(src, /onCloseRef/);
  assert.match(src, /Retry connection/);
});

console.log(`PASS: ${passed} live tests passed`);

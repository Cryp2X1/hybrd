// Unit tests for HYBRD Voice Messages (MIME selection, duration formatting, peak normalization,
// validation/caps, thread previews, speed cycling, mic error mapping, and theme-token / reduced-motion CSS).
// Run: node --experimental-strip-types --experimental-loader ./tools/ts-resolve.mjs tools/test-voice-messages.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  VOICE_MAX_BYTES,
  VOICE_MAX_SECONDS,
  VOICE_PEAKS_COUNT,
  stripMimeParams,
  pickVoiceMime,
  voiceExtension,
  formatVoiceDuration,
  voicePreviewLabel,
  normalizePeaks,
  fallbackPeaks,
  nextVoiceSpeed,
  formatVoiceSpeed,
  validateVoiceBlob,
  friendlyMicError,
  claimVoicePlayback,
  releaseVoicePlayback,
} from '../src/lib/voiceMessage.ts';
import { canEdit, previewText, validateDraft } from '../src/lib/messages.ts';

let passed = 0;
function check(name: string, ok: boolean) {
  assert.ok(ok, name);
  passed++;
}

// 1. MIME selection & extension
check('stripMimeParams removes codec params', stripMimeParams('audio/mp4;codecs=mp4a.40.2') === 'audio/mp4');
check('stripMimeParams lowercases and trims', stripMimeParams(' AUDIO/WEBM ; codecs=opus ') === 'audio/webm');
check('pickVoiceMime prefers audio/mp4 AAC when available (iOS/Android/Mac native)',
  pickVoiceMime((t) => t === 'audio/mp4;codecs=mp4a.40.2' || t === 'audio/webm;codecs=opus') === 'audio/mp4;codecs=mp4a.40.2');
check('pickVoiceMime falls back to webm/opus when mp4 unsupported',
  pickVoiceMime((t) => t === 'audio/webm;codecs=opus') === 'audio/webm;codecs=opus');
check('pickVoiceMime falls back to ogg/opus on Firefox-like support',
  pickVoiceMime((t) => t === 'audio/ogg;codecs=opus') === 'audio/ogg;codecs=opus');
check('pickVoiceMime returns empty when nothing supported',
  pickVoiceMime(() => false) === '');
check('voiceExtension maps all supported audio types',
  voiceExtension('audio/mp4;codecs=mp4a.40.2') === 'm4a' &&
  voiceExtension('audio/webm;codecs=opus') === 'webm' &&
  voiceExtension('audio/ogg') === 'ogg' &&
  voiceExtension('audio/mpeg') === 'mp3' &&
  voiceExtension('audio/wav') === 'wav' &&
  voiceExtension('application/octet-stream') === 'bin');

// 2. Duration formatting & thread preview
check('formatVoiceDuration formats 0, 9, 18, 65, 120 cleanly',
  formatVoiceDuration(0) === '0:00' &&
  formatVoiceDuration(9) === '0:09' &&
  formatVoiceDuration(18) === '0:18' &&
  formatVoiceDuration(65) === '1:05' &&
  formatVoiceDuration(120) === '2:00');
check('formatVoiceDuration clamps negative/NaN/Infinity',
  formatVoiceDuration(-5) === '0:00' && formatVoiceDuration(NaN) === '0:00' && formatVoiceDuration(Infinity) === '0:00');
check('voicePreviewLabel includes formatted duration',
  voicePreviewLabel(18) === 'Voice message · 0:18' && voicePreviewLabel(0) === 'Voice message' && voicePreviewLabel(undefined) === 'Voice message');
check('previewText formats audio messages for direct, self, and group chats',
  previewText({ kind: 'audio', body: '', senderId: 's1', media: { duration: 18 } }, 'me', () => 'Maya', false) === 'Voice message · 0:18' &&
  previewText({ kind: 'audio', body: '', senderId: 'me', media: { duration: 9 } }, 'me', () => 'Maya', false) === 'You: Voice message · 0:09' &&
  previewText({ kind: 'audio', body: '', senderId: 's2', media: { duration: 14 } }, 'me', () => 'Leo Park', true) === 'Leo: Voice message · 0:14');

// 3. Peak normalization & fallback
const norm = normalizePeaks([0.1, 0.5, 1.0, 0.2, 0.8, 0.3], 32);
check('normalizePeaks returns requested count in [10, 100]',
  norm.length === VOICE_PEAKS_COUNT && norm.every((v) => Number.isInteger(v) && v >= 10 && v <= 100));
const down = normalizePeaks(Array.from({ length: 160 }, (_, i) => Math.abs(Math.sin(i / 5))), 32);
check('normalizePeaks downsamples long recordings cleanly', down.length === 32 && Math.max(...down) === 100);
check('normalizePeaks handles empty input', normalizePeaks([]).length === VOICE_PEAKS_COUNT);
const fb1 = fallbackPeaks('msg-1');
const fb2 = fallbackPeaks('msg-1');
const fb3 = fallbackPeaks('msg-2');
check('fallbackPeaks is deterministic per id and distinct across ids',
  JSON.stringify(fb1) === JSON.stringify(fb2) && JSON.stringify(fb1) !== JSON.stringify(fb3));

// 4. Speed cycling & single-active playback bus
check('nextVoiceSpeed cycles 1 -> 1.5 -> 2 -> 1',
  nextVoiceSpeed(1) === 1.5 && nextVoiceSpeed(1.5) === 2 && nextVoiceSpeed(2) === 1);
check('formatVoiceSpeed formats pills', formatVoiceSpeed(1) === '1x' && formatVoiceSpeed(1.5) === '1.5x' && formatVoiceSpeed(2) === '2x');
let pausedA = false;
claimVoicePlayback('a', () => { pausedA = true; });
claimVoicePlayback('b', () => {});
check('claimVoicePlayback pauses previous active voice message', pausedA === true);
releaseVoicePlayback('b');

// 5. Validation & caps + message rules
check('validateVoiceBlob accepts valid mp4 voice recording',
  validateVoiceBlob({ type: 'audio/mp4;codecs=mp4a.40.2', size: 120_000, duration: 12 }) === null);
check('validateVoiceBlob rejects unsupported MIME',
  validateVoiceBlob({ type: 'video/mp4', size: 1000, duration: 5 }) !== null);
check('validateVoiceBlob rejects empty blob',
  validateVoiceBlob({ type: 'audio/webm', size: 0, duration: 5 }) !== null);
check('validateVoiceBlob rejects >5 MB blob',
  validateVoiceBlob({ type: 'audio/webm', size: VOICE_MAX_BYTES + 1, duration: 20 }) !== null);
check('validateVoiceBlob rejects <0.5s accidental tap',
  validateVoiceBlob({ type: 'audio/webm', size: 2000, duration: 0.2 }) !== null);
check('validateVoiceBlob rejects >120s recording',
  validateVoiceBlob({ type: 'audio/webm', size: 100_000, duration: VOICE_MAX_SECONDS + 5 }) !== null);
check('validateDraft allows audio with media and empty body, rejects audio without media',
  validateDraft({ kind: 'audio', body: '', hasMedia: true }) === null &&
  validateDraft({ kind: 'audio', body: '', hasMedia: false }) !== null);
check('canEdit returns false for audio messages',
  canEdit({ senderId: 'me', kind: 'audio', createdAt: Date.now() }, 'me', Date.now()) === false);

// 6. Mic error mapping
check('friendlyMicError maps NotAllowedError, NotFoundError, NotSupportedError',
  /blocked|allow/i.test(friendlyMicError({ name: 'NotAllowedError' })) &&
  /no microphone/i.test(friendlyMicError({ name: 'NotFoundError' })) &&
  /not supported|isn’t supported/i.test(friendlyMicError({ name: 'NotSupportedError' })));

// 7. Theme-token & reduced-motion compliance on voice CSS
const css = fs.readFileSync('src/styles.css', 'utf8');
const voiceStart = css.indexOf('/* ---------- Voice messages');
assert.ok(voiceStart > 0, 'Voice CSS section exists in src/styles.css');
const voiceBlock = css.slice(voiceStart);
check('voice CSS uses zero raw hex colors', !/#[0-9a-fA-F]{3,8}/.test(voiceBlock));
check('voice CSS respects prefers-reduced-motion: reduce', voiceBlock.includes('prefers-reduced-motion: reduce'));

console.log(`test-voice-messages: ${passed} checks passed`);

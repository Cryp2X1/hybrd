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
import { canEdit, canUnsend, previewText, validateDraft } from '../src/lib/messages.ts';
import { dlFileName } from '../src/lib/dmDownload.ts';
import { DemoBackend, type DemoState } from '../src/lib/socialDemo.ts';
import { DemoDm, seedDm, DM_ME, type DmDemoState } from '../src/lib/messagesDemo.ts';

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


// 8. Press-and-hold / context menu on voice bubbles
const voiceSrc = fs.readFileSync('src/components/VoiceMessage.tsx', 'utf8');
const bubbleSrc = voiceSrc.slice(voiceSrc.indexOf('export function VoiceMessageBubble'), voiceSrc.indexOf('export function VoiceRecorderBar') > 0 ? voiceSrc.indexOf('export function VoiceRecorderBar') : undefined);
check('voice bubble no longer stops pointerdown (press-and-hold reaches the message bubble)', !/onPointerDown=\{\(e\) => e\.stopPropagation\(\)\}/.test(bubbleSrc) && !/onWaveDown[\s\S]{0,200}stopPropagation/.test(bubbleSrc));
check('voice bubble swallows the click after the long-press menu opened', /onClickCapture/.test(bubbleSrc) && /dm-menu-layer/.test(voiceSrc));
check('waveform press no longer seeks on pointer-down (still hold can open the menu)', !/const onWaveDown[\s\S]*?seekToRatio[\s\S]*?const onWaveMove/.test(bubbleSrc));
check('waveform still scrubs on horizontal drag and seeks on a quick tap', /scrubbing\.current = true/.test(bubbleSrc) && /seekToRatio\(ratioFromPointer\(e\)\)/.test(bubbleSrc));
const compSrc = fs.readFileSync('src/components/Messages.tsx', 'utf8');
check('message bubble binds press-and-hold for every non-system kind, audio included', /usePressToReact\(\{ onOpen: \(r, id\) => p\.onMenu\(m, r, id\), disabled: m\.kind === 'system' \|\| !!m\.pending \}\)/.test(compSrc));
check('voice bubbles render inside the press-and-hold bubble', /\{audio && <VoiceMessageBubble/.test(compSrc));
check('lifting the finger after a long-press does not close the menu via the backdrop', /if \(!freshPress\.current\) return; onClose\(\);/.test(compSrc));
check('voice CSS disables iOS callout + selection', /\.dm-voice, \.dm-voice \* \{ -webkit-touch-callout: none;/.test(css));

// 9. Menu items for audio
const pageSrc = fs.readFileSync('src/pages/Messages.tsx', 'utf8');
check('audio gets a direct Download action', /m\.kind === 'audio' && m\.media\?\.url[\s\S]{0,200}?downloadVoice\(m\)/.test(pageSrc));
const audioMsg = { id: 'a', conversationId: 'c', senderId: DM_ME, kind: 'audio' as const, body: '', createdAt: Date.now(), media: { url: 'x', w: 0, h: 0, mime: 'audio/mp4', duration: 4 } };
check('Edit is never offered on voice messages', !canEdit(audioMsg, DM_ME));
check('Unsend for everyone is offered on own recent voice messages', canUnsend(audioMsg, DM_ME));
check('reply quote text for audio is “Voice message · 0:04”', previewText({ ...audioMsg, senderId: '_' }, DM_ME, () => 'Maya') === 'Voice message · 0:04');
check('reply quote shows a mic icon for audio', /m\.reply\.kind === 'audio'[^\n]*dm-quote-mic/.test(compSrc) && /replyTo!\.kind === 'audio'[^\n]*name="mic"/.test(pageSrc));
check('download filename: m4a / webm / ogg / wav', dlFileName({ ...audioMsg, createdAt: Date.UTC(2026, 11, 4) }, 'audio/mp4;codecs=mp4a.40.2') === 'hybrd-voice-message-2026-12-04.m4a'
  && dlFileName(audioMsg, 'audio/webm;codecs=opus').endsWith('.webm') && dlFileName(audioMsg, 'audio/ogg').endsWith('.ogg') && dlFileName(audioMsg, 'audio/wav').endsWith('.wav'));

// 10. Demo backend: reply, react, forward, unsend, delete-for-me on voice messages
{
  let soc: DemoState | null = null; let dms: DmDemoState | null = null; const clock = Date.now();
  const social = new DemoBackend({ load: async () => soc, save: async (s) => { soc = structuredClone(s); }, blobUrl: () => 'blob:test', now: () => clock });
  const dm = new DemoDm({ load: async () => dms, save: async (s) => { dms = structuredClone(s); }, world: () => social.peek(), act: (a) => social.act(a), searchPeople: (x) => social.search(x), blobUrl: () => 'blob:dm', now: () => clock });
  await dm.messages('c-maya').catch(() => null);
  if (!dms) { seedDm; }
  const list = await dm.messages('c-maya');
  const recv = list.find((m) => m.kind === 'audio' && !m.mine)!;
  const sent = list.find((m) => m.kind === 'audio' && m.mine)!;
  check('demo chat has received + sent voice messages', !!recv && !!sent);
  await dm.react(recv.id, 'love');
  let after = await dm.messages('c-maya');
  check('react ❤️ on a received voice message', after.find((m) => m.id === recv.id)?.myReaction === 'love' && (after.find((m) => m.id === recv.id)?.reactions.total || 0) >= 1);
  await dm.react(recv.id, null);
  after = await dm.messages('c-maya');
  check('removing the reaction on a voice message', after.find((m) => m.id === recv.id)?.myReaction == null);
  await dm.react(sent.id, 'like');
  after = await dm.messages('c-maya');
  check('react 👍 on a sent voice message', after.find((m) => m.id === sent.id)?.myReaction === 'like');
  await dm.send('c-maya', { clientId: 'reply-voice-1', kind: 'text', body: 'Nice!', replyTo: recv.id });
  after = await dm.messages('c-maya');
  const rep = after.find((m) => m.id === 'reply-voice-1');
  check('reply to a voice message quotes it with kind audio', !!rep?.reply && rep.reply.kind === 'audio' && /Voice message · 0:\d\d/.test(rep.reply.preview));
  await dm.forward(sent.id, ['c-leo']);
  const leo = await dm.messages('c-leo');
  const fw = leo.find((m) => m.kind === 'audio' && m.forwarded);
  check('forward keeps audio kind, duration, peaks and mime', !!fw && fw.media?.duration === sent.media?.duration && (fw.media?.peaks?.length || 0) === (sent.media?.peaks?.length || 0) && fw.media?.mime === sent.media?.mime && !!fw.media?.url);
  await dm.unsend(sent.id);
  after = await dm.messages('c-maya');
  const un = after.find((m) => m.id === sent.id);
  check('unsend voice message removes its media', !!un?.deletedAt && !un.media);
  check('forwarded copy survives unsending the original (own copy of the audio)', (await dm.messages('c-leo')).some((m) => m.id === fw?.id && !!m.media));
  await dm.deleteForMe(recv.id);
  after = await dm.messages('c-maya');
  check('delete for me hides a received voice message', !after.some((m) => m.id === recv.id));
}

// 11. Supabase paths (read-only source checks): forward copies audio, unsend removes audio object, reactions keyed by message
const sbSrc = fs.readFileSync('src/lib/messagesSupabase.ts', 'utf8');
check('Supabase forward copies the source media into the destination chat (audio included)', /forwardOf: origin/.test(sbSrc) && /const fm: Row = \{ \.\.\.src\.media, path: await copy/.test(sbSrc));
check('Supabase unsend removes media.path from storage (audio object cleaned up)', /\[existing\?\.media\?\.path, existing\?\.media\?\.poster_path\]/.test(sbSrc));
const schema = fs.readFileSync('supabase/schema.sql', 'utf8');
check('message_reactions is keyed by message_id with no kind restriction (no migration needed)', /create table if not exists public\.message_reactions \(\s*message_id\s+uuid not null references public\.messages \(id\)/.test(schema));

console.log(`test-voice-messages: ${passed} checks passed`);

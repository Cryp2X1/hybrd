// Unit tests for Messages video thumbnail helpers, fallback rules, and UI/CSS invariants.
import { readFileSync } from 'node:fs';
import {
  VIDEO_THUMB_MAX_EDGE,
  VIDEO_THUMB_MIME,
  VIDEO_THUMB_QUALITY,
  clampBubbleAspect,
  fitThumbSize,
  fmtVideoDuration,
  isMostlyBlackFrame,
  pickFallbackSeekTime,
  pickSeekTime,
  posterMimeFromPath,
  videoPosterUrlWithFragment,
} from '../src/lib/videoThumb';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) { pass++; console.log('  ok ', name); }
  else { fail++; console.error('  FAIL', name, detail ?? ''); }
}

console.log('test-video-thumbs');

// 1. Constants
check('constants: 640px max edge, 0.82 JPEG', VIDEO_THUMB_MAX_EDGE === 640 && VIDEO_THUMB_QUALITY === 0.82 && VIDEO_THUMB_MIME === 'image/jpeg');

// 2. fitThumbSize
{
  const p = fitThumbSize(1080, 1920);
  check('fitThumbSize: iPhone 1080x1920 portrait -> 360x640', p.w === 360 && p.h === 640, p);
  const l = fitThumbSize(1920, 1080);
  check('fitThumbSize: 1920x1080 landscape -> 640x360', l.w === 640 && l.h === 360, l);
  const sq = fitThumbSize(1000, 1000);
  check('fitThumbSize: 1000x1000 square -> 640x640', sq.w === 640 && sq.h === 640, sq);
  const sm = fitThumbSize(320, 480);
  check('fitThumbSize: smaller than maxEdge is not upscaled', sm.w === 320 && sm.h === 480, sm);
  const bad = fitThumbSize(0, -10);
  check('fitThumbSize: invalid dims fall back to 16:9 at maxEdge', bad.w === 640 && bad.h === 360, bad);
}

// 3. pickSeekTime & pickFallbackSeekTime
{
  check('pickSeekTime: 7s MOV -> 0.5s', pickSeekTime(7) === 0.5, pickSeekTime(7));
  check('pickSeekTime: 2s clip -> 0.2s', pickSeekTime(2) === 0.2, pickSeekTime(2));
  check('pickSeekTime: 0.2s micro clip -> 0.05s', pickSeekTime(0.2) === 0.05, pickSeekTime(0.2));
  check('pickSeekTime: missing/NaN duration -> 0.1s', pickSeekTime(undefined) === 0.1 && pickSeekTime(NaN) === 0.1);
  check('pickFallbackSeekTime: 7s MOV -> 1.5s', pickFallbackSeekTime(7) === 1.5, pickFallbackSeekTime(7));
  check('pickFallbackSeekTime: 2.1s clip -> 0.7s', pickFallbackSeekTime(2.1) === 0.7, pickFallbackSeekTime(2.1));
}

// 4. fmtVideoDuration
{
  check('fmtVideoDuration: 7s -> 0:07', fmtVideoDuration(7) === '0:07', fmtVideoDuration(7));
  check('fmtVideoDuration: 84s -> 1:24', fmtVideoDuration(84) === '1:24', fmtVideoDuration(84));
  check('fmtVideoDuration: 0.3s -> 0:01', fmtVideoDuration(0.3) === '0:01', fmtVideoDuration(0.3));
  check('fmtVideoDuration: invalid/0 -> empty', fmtVideoDuration(0) === '' && fmtVideoDuration(undefined) === '' && fmtVideoDuration(-5) === '' && fmtVideoDuration(NaN) === '');
}

// 5. videoPosterUrlWithFragment
{
  check('videoPosterUrlWithFragment: appends #t=0.1', videoPosterUrlWithFragment('https://x.test/a.mov?token=1') === 'https://x.test/a.mov?token=1#t=0.1');
  check('videoPosterUrlWithFragment: keeps existing fragment', videoPosterUrlWithFragment('https://x.test/a.mov#t=2') === 'https://x.test/a.mov#t=2');
  check('videoPosterUrlWithFragment: empty -> empty', videoPosterUrlWithFragment('') === '');
}

// 6. posterMimeFromPath
{
  check('posterMimeFromPath: jpg/jpeg/webp/png + query',
    posterMimeFromPath('c/u/1.jpg') === 'image/jpeg' &&
    posterMimeFromPath('c/u/1.jpeg?v=2') === 'image/jpeg' &&
    posterMimeFromPath('c/u/1.webp') === 'image/webp' &&
    posterMimeFromPath('c/u/1.png') === 'image/png' &&
    posterMimeFromPath(undefined) === 'image/jpeg');
}

// 7. clampBubbleAspect
{
  check('clampBubbleAspect: normal portrait & landscape preserved', clampBubbleAspect(720, 900) === '720 / 900' && clampBubbleAspect(1280, 720) === '1280 / 720');
  check('clampBubbleAspect: ultra-tall clamped to 9/16', clampBubbleAspect(300, 2000) === '9 / 16');
  check('clampBubbleAspect: ultra-wide clamped to 16/9', clampBubbleAspect(2400, 400) === '16 / 9');
  check('clampBubbleAspect: invalid defaults to 4/5', clampBubbleAspect(0, 0) === '4 / 5' && clampBubbleAspect(undefined, undefined) === '4 / 5');
}

// 8. isMostlyBlackFrame
{
  const black = new Uint8ClampedArray(32 * 32 * 4);
  for (let i = 3; i < black.length; i += 4) black[i] = 255;
  const transparent = new Uint8ClampedArray(32 * 32 * 4);
  const bright = new Uint8ClampedArray(32 * 32 * 4);
  for (let i = 0; i < bright.length; i += 4) { bright[i] = 120; bright[i + 1] = 140; bright[i + 2] = 160; bright[i + 3] = 255; }
  check('isMostlyBlackFrame: black & transparent -> true, bright -> false',
    isMostlyBlackFrame(black) === true && isMostlyBlackFrame(transparent) === true && isMostlyBlackFrame(bright) === false && isMostlyBlackFrame(new Uint8ClampedArray(0)) === true);
}

// 9. Source & CSS checks
{
  const comp = readFileSync('src/components/Messages.tsx', 'utf8');
  const page = readFileSync('src/pages/Messages.tsx', 'utf8');
  const css = readFileSync('src/styles.css', 'utf8');
  const supa = readFileSync('src/lib/messagesSupabase.ts', 'utf8');

  check('Messages.tsx component: uses VideoMessageBubble with single play button + duration pill + live fallback',
    comp.includes('VideoMessageBubble') &&
    comp.includes('dm-vid-card') &&
    comp.includes('dm-vid-play') &&
    comp.includes('dm-vid-dur') &&
    comp.includes('videoPosterUrlWithFragment(url)'));

  check('Messages.tsx page: never uploads fake placeholder poster and revokes preview URLs',
    page.includes('v.hasRealPoster ? v.msgThumb : undefined') &&
    page.includes('URL.revokeObjectURL(pUrl)') &&
    page.includes('dm-att-play'));

  check('styles.css: defines video thumbnail card, frosted play button, duration pill, pointer-events:none on live video, and reduced motion',
    css.includes('.dm-vid-card') &&
    css.includes('.dm-vid-play') &&
    css.includes('.dm-vid-dur') &&
    css.includes('.dm-vid-live { pointer-events: none;') &&
    css.includes('@media (prefers-reduced-motion: reduce) { .dm-vid-play'));

  check('messagesSupabase.ts: cleans up video + poster on unsend and preserves poster MIME on forward',
    supa.includes('posterMimeFromPath(src.media.poster_path)') &&
    supa.includes('existing?.media?.poster_path'));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);

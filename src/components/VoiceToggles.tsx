// Voice countdown / distance announcement switches: full rows for Settings and Record, a compact chip for timers.
import { useEffect, useState } from 'react';
import { Toggle } from './ActivityPrivacy';
import { Icon } from './Icon';
import { useStore } from '../lib/store';
import { unlockAudio } from '../lib/cues';
import { setVoicePrefs, speakNow, voicePrefsOf, type VoicePrefs } from '../lib/voiceCues';
import { clearBadVoices, currentVoice, describeVoice, deviceVoices, diagInfo, diagLine, fallbackNote, onVoicesChanged, previewLine, resolveVoice, setVoiceChoice, badVoiceSet, voiceChoiceOf, voiceSupported, voicesFor, type Gender, type VoiceChoice } from '../lib/voices';

type Which = keyof VoicePrefs;
const COPY: Record<Which, { title: string; sub: string; on: string }> = {
  countdown: { title: 'Voice countdown (last 10 sec)', sub: 'Says “10, 9 … 1” at the end of every timer phase, rest and hold, then “Go”, “Rest” or “Time”', on: 'Three. Two. One. Go' },
  distance: { title: 'Distance announcements (every mile/km)', sub: 'GPS run, walk and ride: distance, time and last-split pace (rides: average speed). Follows your mi | km setting', on: 'Distance announcements on' },
  calm: { title: 'Gentle end countdown', sub: 'Meditation and breathwork: a soft, slow 10 … 1 before the closing bell. Off by default so a count doesn’t break the stillness', on: 'Three. Two. One' },
};

export function useVoiceToggle(which: Which) {
  const { profile, setProfile } = useStore();
  const prefs = voicePrefsOf(profile);
  const on = prefs[which];
  const toggle = () => {
    const next = { ...prefs, [which]: !on };
    unlockAudio(); // inside the tap: unlocks speech on iOS
    setVoicePrefs(next);
    setProfile({ voiceCues: { ...(profile.voiceCues || {}), [which]: !on } });
    if (!on) speakNow(COPY[which].on, which === 'calm' ? { rate: 0.85, volume: 0.7 } : {});
  };
  return { on, toggle };
}

export function VoiceToggle({ which, testid }: { which: Which; testid?: string }) {
  const { on, toggle } = useVoiceToggle(which);
  return <Toggle on={on} onClick={toggle} title={COPY[which].title} sub={COPY[which].sub} testid={testid || 'voice-' + which} />;
}

/** Compact on/off chip for the timer and map screens. */
export function VoiceChip({ which, label, testid }: { which: Which; label: string; testid?: string }) {
  const { on, toggle } = useVoiceToggle(which);
  return (
    <button type="button" className={'chip voice-chip ' + (on ? 'on' : '')} onClick={toggle} aria-pressed={on} data-testid={testid || 'chip-voice-' + which} title={COPY[which].title}>
      <Icon name="volume" size={14} />{label}: {on ? 'On' : 'Off'}
    </button>
  );
}

// ---------------------------------------------------------------- Female / Male voice (one setting for every voice in the app)
/** Saves the Female / Male choice (and optionally a named voice) and plays a short preview in it. */
export function useVoiceChoice() {
  const { profile, setProfile } = useStore();
  const [, bump] = useState(0);
  useEffect(() => onVoicesChanged(() => bump((n) => n + 1)), []); // the voice list loads asynchronously in Chrome
  const choice = voiceChoiceOf(profile);
  const list = deviceVoices();
  const resolved = resolveVoice(list, choice, badVoiceSet());
  const preview = () => { unlockAudio(); speakNow(previewLine(currentVoice()), { rate: 0.95, pitch: 0.97 }); };
  const choose = (gender: Gender, name?: string, say = true) => {
    unlockAudio(); // inside the tap: unlocks speech on iOS
    const next: VoiceChoice = name ? { gender, name } : { gender };
    setVoiceChoice(next);
    const vc = { ...(profile.voiceCues || {}), gender } as NonNullable<typeof profile.voiceCues>;
    if (name) vc.voiceName = name; else delete vc.voiceName;
    setProfile({ voiceCues: vc });
    if (say) speakNow(previewLine(currentVoice()), { rate: 0.95, pitch: 0.97 });
  };
  return { choice, list, resolved, choose, preview, supported: voiceSupported(), note: fallbackNote(resolved, choice), diag: diagInfo() };
}

const MORE_VOICES = () => {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone: Settings › Accessibility › Spoken Content › Voices — download an “Enhanced” or “Premium” voice, then reopen HYBRD.';
  if (/Android/i.test(ua)) return 'Android: Settings › search “Text-to-speech” › install or switch voices, then reopen HYBRD.';
  if (/Mac/i.test(ua)) return 'Mac: System Settings › Accessibility › Spoken Content › System Voice › Manage Voices.';
  return 'Windows: Settings › Time & language › Speech › Manage voices. More natural voices appear in Edge.';
};

/**
 * The Female | Male switch + named voices + Preview. Changing it changes meditation guidance, the 10-second countdown,
 * mile / km announcements and every other spoken cue at once. compact = just the switch, Preview and any note.
 */
export function VoicePicker({ compact, testid }: { compact?: boolean; testid?: string }) {
  const v = useVoiceChoice();
  const tid = testid || 'voice-picker';
  if (!v.supported) return <p className="muted small" data-testid={tid + '-unsupported'}>Spoken voices aren’t available in this browser. Everything still appears on screen.</p>;
  const named = voicesFor(v.list, v.choice.gender, 4);
  const sel = v.choice.name && named.some((x) => x.voice.name === v.choice.name) ? v.choice.name : '';
  return (
    <div className="voice-picker" data-testid={tid}>
      <div className="vp-row">
        <div className="vp-seg" role="radiogroup" aria-label="Voice">
          {(['female', 'male'] as Gender[]).map((g) => (
            <button key={g} type="button" role="radio" aria-checked={v.choice.gender === g} className={v.choice.gender === g ? 'on' : ''} data-testid={tid + '-' + g} onClick={() => v.choose(g, g === v.choice.gender ? v.choice.name : undefined)}>{g === 'female' ? 'Female' : 'Male'}</button>
          ))}
        </div>
        <button type="button" className="btn sm vp-prev" data-testid={tid + '-preview'} onClick={v.preview}><Icon name="volume" size={16} />Preview</button>
      </div>
      {!compact && named.length > 1 && <div className="chips vp-names" role="group" aria-label="Choose a voice">
        <button type="button" className={'chip ' + (!sel ? 'on' : '')} aria-pressed={!sel} data-testid={tid + '-auto'} onClick={() => v.choose(v.choice.gender, undefined)}>Best available</button>
        {named.map((x) => <button key={x.voice.name + x.voice.lang} type="button" className={'chip ' + (sel === x.voice.name ? 'on' : '')} aria-pressed={sel === x.voice.name} data-testid={tid + '-name'} onClick={() => v.choose(v.choice.gender, x.voice.name)}>{x.label}</button>)}
      </div>}
      <p className="muted small vp-now" data-testid={tid + '-now'}>Speaking now: <b>{v.resolved.label}</b></p>
      {!compact && <p className="muted small vp-diag" data-testid={tid + '-diag'}>{diagLine({ total: v.diag.total, english: v.diag.english, using: describeVoice(v.resolved) })}</p>}
      {v.diag.lastResult && (!compact || v.diag.fellBack || v.diag.lastError) && <p className={'small ' + (v.diag.fellBack || v.diag.lastError ? 'vp-note' : 'muted vp-last')} role={v.diag.fellBack || v.diag.lastError ? 'status' : undefined} data-testid={tid + '-result'}>{v.diag.lastResult}</p>}
      {!compact && v.diag.badCount > 0 && <button type="button" className="link vp-reset" style={{ justifySelf: 'start' }} data-testid={tid + '-reset'} onClick={clearBadVoices}>Reset voice checks ({v.diag.badCount} skipped on this device)</button>}
      {v.note && <p className="vp-note small" role="note" data-testid={tid + '-note'}>{v.note}</p>}
      {!compact && <p className="muted small" style={{ margin: '6px 0 0' }}>{MORE_VOICES()}</p>}
    </div>
  );
}

/** Compact Voice: Female / Male chip for timer screens: tap to switch, you hear the new voice. */
export function VoiceGenderChip({ testid }: { testid?: string }) {
  const v = useVoiceChoice();
  if (!v.supported) return null;
  const female = v.choice.gender === 'female';
  return (
    <button type="button" className="chip voice-chip" onClick={() => v.choose(female ? 'male' : 'female', undefined)} data-testid={testid || 'chip-voice-gender'} title="Switch between a female and a male voice for every spoken cue">
      <Icon name="volume" size={14} />Voice: {female ? 'Female' : 'Male'}
    </button>
  );
}

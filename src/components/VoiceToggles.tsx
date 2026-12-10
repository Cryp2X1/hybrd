// Voice countdown / distance announcement switches: full rows for Settings and Record, a compact chip for timers.
import { Toggle } from './ActivityPrivacy';
import { Icon } from './Icon';
import { useStore } from '../lib/store';
import { unlockAudio } from '../lib/cues';
import { setVoicePrefs, speakNow, voicePrefsOf, type VoicePrefs } from '../lib/voiceCues';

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

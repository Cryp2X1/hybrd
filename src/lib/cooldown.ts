// Post-workout recovery prompts: a breathing, meditation and stretch option matched to the session.
// General wellness only: not medical advice, treatment or a validated recovery protocol.
import { isHard, typicalSession, dayOf } from './mind';
import type { Workout } from './types';

export interface CooldownOption { id: 'breathe' | 'meditate' | 'stretch'; title: string; meta: string; to: string; icon: string }
export interface Cooldown { hard: boolean; lead: string; options: CooldownOption[] }
export const COOLDOWN_NOTE = 'General wellness only, not medical advice. Skip anything that doesn’t feel right.';

const UPPER: Workout['type'][] = ['strength', 'calisthenics'];

export function cooldownFor(w: Workout, all: Workout[]): Cooldown {
  const typical = typicalSession(all.filter((x) => x.id !== w.id), dayOf(w.date));
  const hard = isHard(w, typical);
  const min = Math.round(w.durationSec / 60);
  const lead = hard
    ? `That was a hard one${w.rpe ? ` (RPE ${w.rpe}${min ? ' · ' + min + ' min' : ''})` : min >= 90 ? ` (${min} min)` : ''}. A few minutes of slow breathing with long exhales is an easy way to start winding down.`
    : 'Nice work. Take 3–5 minutes to cool down before you move on.';
  const options: CooldownOption[] = [
    hard ? { id: 'breathe', title: 'Cyclic sighing', meta: 'Breathing · 5 min', to: '/mind/breathe/sigh', icon: 'mind' }
      : { id: 'breathe', title: 'Resonance breathing', meta: 'Breathing · 5 min', to: '/mind/breathe/resonance', icon: 'mind' },
    { id: 'meditate', title: 'Post-Workout Downshift', meta: 'Guided meditation · 5 min', to: '/train/meditate/downshift', icon: 'moon' },
    UPPER.includes(w.type) ? { id: 'stretch', title: 'Upper body & wrists', meta: 'Easy stretch', to: '/mind/routine/upper', icon: 'repeat' }
      : { id: 'stretch', title: 'Post-run / ride stretch', meta: 'Easy stretch', to: '/mind/routine/post-run', icon: 'repeat' },
  ];
  return { hard, lead, options };
}

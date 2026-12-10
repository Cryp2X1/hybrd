// In-app confirmation dialogs (replaces the browser confirm popup everywhere). A promise-based helper: await askConfirm({...}).
// The ConfirmProvider (components/ConfirmDialog.tsx) renders the dialog; this module is pure so it can be unit-tested.
import type { ReactNode } from 'react';

export type ConfirmTone = 'danger' | 'caution';
export interface ConfirmOpts {
  title: string;
  /** What exactly happens / is lost. */
  body?: ReactNode;
  /** Specifics shown as chips, e.g. ["6 exercises", "42 min", "5.2 mi"]. */
  facts?: string[];
  /** Label of the main button. Use a verb + noun ("Discard workout"), never "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  /** danger = red (deletes / can't be undone), caution = amber (important but recoverable). */
  tone?: ConfirmTone;
  /** Adds the "This can't be undone." line. */
  permanent?: boolean;
  /** Icon name from components/Icon (default: alert triangle for danger, info for caution). */
  icon?: string;
  /** data-testid for the confirm button. */
  testid?: string;
}

/** Taps / clicks inside this window after the dialog opens are ignored (ghost taps from the tap that opened it). */
export const GHOST_MS = 280;
export const isGhostTap = (openedAt: number, now: number) => now - openedAt < GHOST_MS;

/** The control that was last tapped, so focus can go back to it when the alert closes (iOS buttons never take focus on tap). */
let trigger: Element | null = null;
export const noteTrigger = (el: EventTarget | null) => { trigger = el instanceof Element ? el.closest('button, a, [role="button"], input') : null; };
export const lastTrigger = () => trigger;

type Ask = (o: ConfirmOpts) => Promise<boolean>;
let impl: Ask | null = null;
export function registerConfirm(fn: Ask | null) { impl = fn; }
/** Ask the person to confirm. Resolves true only when they press the confirm button; Cancel, Escape and a backdrop tap resolve false. */
export const askConfirm: Ask = (o) => (impl ? impl(o) : Promise.resolve(false));
/** Hook form (same function) so components read naturally: const ask = useConfirm(); if (await ask({...})) … */
export const useConfirm = (): Ask => askConfirm;

// ---------- wording helpers
const plural = (n: number, w: string) => n + ' ' + w + (n === 1 ? '' : 's');
export const countFact = (n: number, w: string) => (n > 0 ? plural(n, w) : '');
export const durationFact = (sec: number) => {
  const s = Math.round(sec); if (!(s > 0)) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? h + ' h ' + String(m).padStart(2, '0') + ' min' : m ? m + ' min' : s + ' sec';
};
export const compactFacts = (a: (string | false | null | undefined)[]) => a.filter((x): x is string => !!x);

// Help Center open/close state shared by every Help button (top bar on phones, top-right bar + sidebar on desktop,
// Settings › Help) and the one Help Center panel the app shell mounts. Tiny external store, no context needed.
import { useSyncExternalStore } from 'react';

export type HelpView = 'home' | 'new' | 'thread';
export interface HelpCenterState { open: boolean; view: HelpView; ticketId: string | null; unread: number; available: boolean | null }
let state: HelpCenterState = { open: false, view: 'home', ticketId: null, unread: 0, available: null };
const subs = new Set<() => void>();
const set = (p: Partial<HelpCenterState>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** Opens the Help Center: the home screen, a new chat, or one ticket. */
export function openHelp(o: { view?: HelpView; ticketId?: string } = {}) { set({ open: true, view: o.ticketId ? 'thread' : o.view || 'home', ticketId: o.ticketId || null }); }
export function closeHelp() { set({ open: false }); }
export function showHelpView(view: HelpView, ticketId: string | null = null) { set({ view, ticketId }); }
export function setHelpStatus(p: { unread?: number; available?: boolean | null }) {
  if ((p.unread === undefined || p.unread === state.unread) && (p.available === undefined || p.available === state.available)) return;
  set(p);
}
export const useHelpCenter = () => useSyncExternalStore(subscribe, () => state, () => state);

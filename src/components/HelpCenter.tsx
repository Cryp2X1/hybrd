// Help Center entry points + host. HelpButton appears in the phone top bar, the desktop top-right bar and the desktop
// sidebar footer, so the Help Center is one tap away on every screen. HelpHost (mounted once by the app shell) picks
// the backend, keeps the unread dot fresh and renders the panel (lazy) when it's open.
import { lazy, Suspense, useEffect, useState } from 'react';
import { Icon } from './Icon';
import { useAuth } from '../lib/auth';
import { getSupabase } from '../lib/supabase';
import { browserKV } from '../lib/support';
import { DemoHelp, HELP_CHANGED_EVENT, HELP_DEMO_KEY, helpUnavailable, LiveHelp, type HelpBackend } from '../lib/help';
import { openHelp, setHelpStatus, useHelpCenter } from '../lib/helpCenter';

import '../help.css';

const HelpPanel = lazy(() => import('./HelpPanel'));

/** Live accounts → help_* RPCs; Local mode (no server) → the on-device demo. */
export function useHelpBackend(): HelpBackend | null {
  const { configured, ready, user } = useAuth();
  const [b, setB] = useState<HelpBackend | null>(null);
  useEffect(() => {
    let alive = true;
    if (configured && !ready) return;
    if (configured && user) getSupabase().then((sb) => { if (alive) setB(sb ? new LiveHelp(sb) : new DemoHelp(browserKV)); });
    else if (!configured) setB(new DemoHelp(browserKV));
    else setB(null);
    return () => { alive = false; };
  }, [configured, ready, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return b;
}

export function HelpButton({ variant }: { variant: 'top' | 'desk' | 'side' }) {
  const { unread, open } = useHelpCenter();
  const label = 'Help Center' + (unread ? ', ' + unread + ' new repl' + (unread === 1 ? 'y' : 'ies') : '');
  const dot = unread > 0 ? <span className="hc-dot" data-testid={'help-dot-' + variant} aria-hidden="true" /> : null;
  if (variant === 'top') return <button type="button" className={'top-help' + (open ? ' on' : '')} onClick={() => openHelp()} aria-label={label} aria-haspopup="dialog" data-testid="help-btn-top"><Icon name="help" size={19} />{dot}</button>;
  if (variant === 'desk') return <button type="button" className={'desk-help' + (open ? ' on' : '')} onClick={() => openHelp()} aria-label={label} aria-haspopup="dialog" data-testid="help-btn-desk"><Icon name="help" size={18} /><span>Help</span>{dot}</button>;
  return <button type="button" className={'side-help' + (open ? ' on' : '')} onClick={() => openHelp()} aria-label={label} aria-haspopup="dialog" data-testid="help-btn-side"><Icon name="help" size={15} /><span>Help</span>{dot}</button>;
}

export function HelpHost() {
  const backend = useHelpBackend();
  const { open } = useHelpCenter();
  useEffect(() => {
    if (!backend) return;
    let alive = true, stopped = false;
    const tick = async () => {
      if (stopped || document.visibilityState !== 'visible') return;
      try { const l = await backend.mine(); if (alive) setHelpStatus({ unread: l.filter((t) => t.unread).length, available: true }); }
      catch (e) { if (alive && helpUnavailable(e)) { stopped = true; setHelpStatus({ unread: 0, available: false }); } }
    };
    tick();
    const iv = window.setInterval(tick, backend.kind === 'live' ? 90_000 : 20_000);
    const onStorage = (e: StorageEvent) => { if (e.key === HELP_DEMO_KEY) tick(); };
    window.addEventListener(HELP_CHANGED_EVENT, tick);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', tick);
    return () => { alive = false; window.clearInterval(iv); window.removeEventListener(HELP_CHANGED_EVENT, tick); window.removeEventListener('storage', onStorage); document.removeEventListener('visibilitychange', tick); };
  }, [backend, open]);
  if (!open) return null;
  return <Suspense fallback={null}><HelpPanel backend={backend} /></Suspense>;
}

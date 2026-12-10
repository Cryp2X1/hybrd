// The in-app alert: replaces the browser’s gray confirm popup. Centered card on a dimmed, blurred backdrop, a tinted
// warning icon, a bold title, what is lost, a filled red (danger) or amber (caution) action and a neutral Cancel that has
// the focus. Escape / backdrop tap = cancel. Ghost taps in the first 280 ms are ignored.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Icon } from './Icon';
import { GHOST_MS, isGhostTap, lastTrigger, noteTrigger, registerConfirm, type ConfirmOpts } from '../lib/confirm';
import '../confirm.css';

export function ConfirmDialog({ opts, onResult }: { opts: ConfirmOpts; onResult: (ok: boolean) => void }) {
  const tone = opts.tone || 'danger';
  const uid = useId();
  const tid = 'cf-t-' + uid, did = 'cf-d-' + uid;
  const openedAt = useRef(performance.now());
  const cancelRef = useRef<HTMLButtonElement>(null), okRef = useRef<HTMLButtonElement>(null);
  const done = useRef(false);
  const finish = useCallback((ok: boolean) => { if (done.current) return; done.current = true; onResult(ok); }, [onResult]);
  const guarded = (fn: () => void) => () => { if (isGhostTap(openedAt.current, performance.now())) return; fn(); };

  useEffect(() => {
    const ae = document.activeElement as HTMLElement | null;
    const prev = ae && ae !== document.body ? ae : (lastTrigger() as HTMLElement | null);
    cancelRef.current?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    try { navigator.vibrate?.(tone === 'danger' ? [18] : [10]); } catch { /* not supported (iOS) */ }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); return; }
      if (e.key === 'Tab') { // focus trap between the two buttons
        const a = cancelRef.current, b = okRef.current; if (!a || !b) return;
        e.preventDefault(); e.stopPropagation();
        const on = document.activeElement;
        (e.shiftKey ? (on === a ? b : a) : (on === b ? a : b)).focus();
      }
    };
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.body.style.overflow = overflow;
      try { if (prev && document.contains(prev)) prev.focus({ preventScroll: true }); } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="cf-wrap" data-testid="confirm-backdrop" onClick={(e) => { if (e.target === e.currentTarget) guarded(() => finish(false))(); }}>
      <div className={'cf-card ' + tone} role="alertdialog" aria-modal="true" aria-labelledby={tid} aria-describedby={did} data-testid="confirm-dialog" data-tone={tone}>
        <div className="cf-ic" aria-hidden="true"><Icon name={opts.icon || (tone === 'danger' ? 'alert' : 'info')} size={30} stroke={2.2} /></div>
        <h2 id={tid} className="cf-title">{opts.title}</h2>
        <div id={did} className="cf-desc">
          {opts.body && <div className="cf-body" data-testid="confirm-body">{opts.body}</div>}
          {opts.facts && opts.facts.length > 0 && <ul className="cf-facts" data-testid="confirm-facts">{opts.facts.map((f) => <li key={f}>{f}</li>)}</ul>}
          {opts.permanent && <p className="cf-perm" data-testid="confirm-permanent"><Icon name="alert" size={14} />This can’t be undone.</p>}
        </div>
        <div className="cf-actions">
          <button ref={okRef} type="button" className={'cf-btn cf-ok ' + tone} onClick={guarded(() => finish(true))} data-testid={opts.testid || 'confirm-ok'}>{opts.confirmLabel}</button>
          <button ref={cancelRef} type="button" className="cf-btn cf-cancel" onClick={guarded(() => finish(false))} data-testid="confirm-cancel">{opts.cancelLabel || 'Cancel'}</button>
        </div>
      </div>
    </div>
  );
}

interface Item { opts: ConfirmOpts; resolve: (ok: boolean) => void }
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Item[]>([]);
  const loc = useLocation();
  useEffect(() => {
    const tap = (e: Event) => { if (!(e.target instanceof Element && e.target.closest('.cf-wrap'))) noteTrigger(e.target); };
    document.addEventListener('click', tap, true);
    registerConfirm((opts) => new Promise<boolean>((resolve) => setQueue((q) => [...q, { opts, resolve }])));
    return () => { registerConfirm(null); document.removeEventListener('click', tap, true); };
  }, []);
  const cur = queue[0];
  const settle = useCallback((ok: boolean) => setQueue((q) => { q[0]?.resolve(ok); return q.slice(1); }), []);
  // leaving the page (browser Back, a link) cancels the question
  const first = useRef(loc.key);
  useEffect(() => { if (first.current !== loc.key) { first.current = loc.key; setQueue((q) => { q.forEach((i) => i.resolve(false)); return []; }); } }, [loc.key]);
  return <>{children}{cur && <ConfirmDialog key={queue.length + ':' + cur.opts.title + ':' + cur.opts.confirmLabel} opts={cur.opts} onResult={settle} />}</>;
}
export { GHOST_MS };

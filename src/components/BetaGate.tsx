import { useState, type FormEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Brand } from './ui';
import { LegalLinks } from './Legal';
import { shouldGate, unlock } from '../lib/beta';
import '../beta.css';

const cfg = () => (typeof window !== 'undefined' ? window.HYBRD_CONFIG : undefined);
const store = () => { try { return window.localStorage; } catch { return undefined; } };

/** Wraps the app: shows the Private Beta screen until this browser has the invite (link or code). */
export function BetaGate({ children }: { children: ReactNode }) {
  const loc = useLocation();
  const [, setTick] = useState(0);
  if (!shouldGate(cfg(), store(), loc.pathname, loc.search)) return <>{children}</>;
  return <BetaScreen onUnlock={() => setTick((n) => n + 1)} />;
}

function BetaScreen({ onUnlock }: { onUnlock: () => void }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) { setErr('Enter your invite code.'); return; }
    if (unlock(cfg(), store(), code)) { setErr(''); onUnlock(); }
    else setErr('That code isn’t valid. Check your invite link or ask the friend who shared it.');
  };
  return (
    <div className="beta-gate" data-testid="beta-gate">
      <div className="beta-card">
        <Brand className="beta-brand" />
        <div className="beta-kicker"><span className="beta-pill">Private beta</span></div>
        <h1 className="beta-title">Invite-only<span className="y">beta.</span></h1>
        <p className="muted beta-copy">HYBRD is in a private test with friends before it launches on the App Store and Google Play. Open your invite link, or enter the code you were sent.</p>
        <form className="beta-form" onSubmit={submit} noValidate>
          <label className="field">
            <span>Invite code</span>
            <input value={code} onChange={(e) => { setCode(e.target.value); if (err) setErr(''); }} placeholder="HYBRD-XXXX-00" autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} aria-invalid={!!err} aria-describedby={err ? 'beta-err' : undefined} data-testid="beta-code" />
          </label>
          {err && <div className="beta-err" id="beta-err" role="alert" data-testid="beta-err">{err}</div>}
          <button className="btn y big block" type="submit" data-testid="beta-enter">Enter Beta</button>
        </form>
        <p className="muted small beta-note">No invite? Ask the person who shared HYBRD with you.</p>
        <LegalLinks className="beta-legal" />
      </div>
    </div>
  );
}

/** Small "BETA" tag for the desktop sidebar and Settings › About (never in the phone top bar). */
export function BetaTag({ className = '' }: { className?: string }) {
  const c = cfg();
  if (!c?.betaGateEnabled) return null;
  return <span className={`beta-tag ${className}`} data-testid="beta-tag" title="Private beta">Beta</span>;
}

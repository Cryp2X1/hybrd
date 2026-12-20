import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LIBRARY, LIB_KINDS, libById, type LibKind } from '../data/workoutLibrary';
import { exById, blocksToExercises } from '../data/exercises';
import { Pill, Segmented, Sheet } from './ui';
import { Icon } from './Icon';
import { useStore, uid } from '../lib/store';
import { useToast } from '../lib/toast';
import { fmtTime } from '../lib/calc';
import type { Template } from '../lib/types';

/** Train › Templates: HYBRD's built-in HYROX and hybrid sessions. Start one, or copy it into My templates to edit. */
export function TemplateLibrary() {
  const { upsert, data } = useStore();
  const toast = useToast();
  const [kind, setKind] = useState<LibKind | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const list = LIBRARY.filter((t) => kind === 'all' || t.kind === kind);
  const t = open ? libById(open) : null;
  const saved = (id: string) => data.templates.some((x) => x.notes === `library:${id}`);
  const save = (id: string) => {
    const l = libById(id)!;
    upsert<Template>('templates', { id: uid(), updatedAt: Date.now(), name: l.name, type: l.type, exercises: blocksToExercises(l.blocks), notes: `library:${l.id}` });
    toast('Saved to My templates');
  };
  const target = (b: { sets: number; reps?: number; timeSec?: number; distanceM?: number }) => `${b.sets > 1 ? b.sets + ' × ' : ''}${b.reps ? b.reps + ' reps' : b.distanceM ? (b.distanceM >= 1000 ? b.distanceM / 1000 + ' km' : b.distanceM + ' m') : b.timeSec ? fmtTime(b.timeSec) : ''}`;
  return (
    <section className="lib" data-testid="template-library">
      <div className="tier-head"><h2>HYBRD template library</h2><span className="muted small">{LIBRARY.length} sessions</span></div>
      <p className="muted small" style={{ marginTop: -4 }}>Ready-made HYROX and hybrid sessions. Start one in the logger, or save a copy to make it your own.</p>
      <Segmented small value={kind} onChange={setKind} options={LIB_KINDS} />
      <div className="tile-grid lib-grid">
        {list.map((l) => <button key={l.id} className={`tile lib-tile ${l.kind === 'recovery' ? '' : 'feature'}`} onClick={() => setOpen(l.id)} data-testid={`lib-${l.id}`}>
          <div className="kicker">{l.kind === 'hyrox' ? 'HYROX' : l.kind === 'hybrid' ? 'Hybrid' : 'Easy day'} · {l.level}</div>
          <h3>{l.name}</h3>
          <div className="muted small">{l.summary}</div>
          <div className="meta"><Pill>{l.minutes} min</Pill><Pill>{l.focus}</Pill>{saved(l.id) && <Pill tone="yellow">Saved</Pill>}</div>
        </button>)}
      </div>
      <Sheet open={!!t} onClose={() => setOpen(null)} title={t?.name || ''}>
        {t && <div className="lib-sheet" data-testid="lib-sheet">
          <div className="row wrap gap8" style={{ marginBottom: 10 }}><Pill tone="yellow">{t.kind === 'hyrox' ? 'HYROX' : t.kind === 'hybrid' ? 'Hybrid' : 'Easy day'}</Pill><Pill>{t.level}</Pill><Pill>~{t.minutes} min</Pill></div>
          <p style={{ marginTop: 0 }}>{t.summary}</p>
          <div className="lib-sub">The session</div>
          <ol className="lib-blocks">{t.blocks.map((b, i) => <li key={i}><Link to={`/train/exercise/${b.exId}`} onClick={() => setOpen(null)}>{exById(b.exId)?.name || b.exId}</Link><span className="mono">{target(b)}</span>{b.note && <span className="muted small">{b.note}</span>}</li>)}</ol>
          <div className="lib-sub">How to run it</div>
          <ul className="lib-how">{t.how.map((h) => <li key={h}>{h}</li>)}</ul>
          <p className="muted small">Equipment: {t.equipment.join(', ')}. Distances are the official metric ones (ergs and race courses use metres). Warm up first and scale anything that doesn’t feel right.</p>
          <div className="row gap8 lib-actions">
            <Link className="btn y" to={`/train/log?lib=${t.id}`} data-testid="lib-start"><Icon name="play" size={18} />Start workout</Link>
            <button className="btn" onClick={() => save(t.id)} disabled={saved(t.id)} data-testid="lib-save"><Icon name={saved(t.id) ? 'check' : 'plus'} size={18} />{saved(t.id) ? 'In My templates' : 'Save to My templates'}</button>
          </div>
        </div>}
      </Sheet>
    </section>
  );
}

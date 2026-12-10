// /train/meditate/learn/:id — Learn to meditate lessons (plain language, sourced), each linking to a session to try.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { cancelVoice, speakGuidance, speechOk } from '../lib/voiceCues';
import { unlockAudio } from '../lib/cues';
import { VoicePicker } from '../components/VoiceToggles';
import { LESSONS, lessonById, sessionById, type Lesson } from '../data/meditation';
import { MED_SAFETY_SHORT, levelLabel } from '../lib/meditate';
import { Page, Card } from '../components/ui';
import { Icon } from '../components/Icon';
import { SrcPills } from '../components/SrcPills';
import { CrisisCard } from '../components/MindBits';
import '../meditate.css';

/** The lesson as paragraphs for the voice: title, summary, then each heading and paragraph / list item. */
export const lessonSpeech = (l: Pick<Lesson, 'title' | 'summary' | 'blocks'>): string[] => [l.title + '.', l.summary, ...l.blocks.flatMap((b) => [b.h ? b.h + '.' : '', b.p || '', ...(b.list || [])])].filter(Boolean);

/** Optional "Listen" for a lesson: reads it aloud in your chosen voice; stops when you leave or tap Stop. */
function ListenBar({ l }: { l: Lesson }) {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(false); return () => cancelVoice(); }, [l.id]);
  if (!speechOk()) return null;
  const toggle = () => { if (on) { cancelVoice(); setOn(false); return; } unlockAudio(); setOn(true); speakGuidance(lessonSpeech(l), { paraGapMs: 500, rate: 0.92, onDone: () => setOn(false) }); };
  return <div className="stack" style={{ gap: 8 }}><button type="button" className={'btn ' + (on ? '' : 'y')} onClick={toggle} aria-pressed={on} data-testid="lesson-listen"><Icon name={on ? 'pause' : 'volume'} size={16} />{on ? 'Stop listening' : 'Listen to this lesson'}</button>{on && <VoicePicker compact testid="lesson-voice" />}</div>;
}

export default function MeditateLesson() {
  const { id = '' } = useParams();
  const l = lessonById(id);
  const back = '/train?tab=meditate&m=learn';
  if (!l) return <Page title="Learn to meditate" back={back}><Card><p>Lesson not found.</p><Link className="link" to={back}>All lessons →</Link></Card></Page>;
  const i = LESSONS.indexOf(l), next = LESSONS[i + 1], prev = LESSONS[i - 1];
  const tryS = l.tryIt ? sessionById(l.tryIt) : undefined;
  return <Page title={l.title} kicker={'Learn to meditate · ' + (i + 1) + ' of ' + LESSONS.length + ' · ' + l.mins + ' min read'} back={back}>
    <div className="stack med-root" data-testid="meditate-lesson">
      <Card className="med-lesson">
        <p className="med-lede">{l.summary}</p>
        <ListenBar l={l} />
        {l.blocks.map((b, k) => <div key={k}>
          {b.h && <h3>{b.h}</h3>}
          {b.p && <p>{b.p}</p>}
          {b.list && <ul className="cues">{b.list.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>)}
        <SrcPills ids={l.src} />
      </Card>
      {tryS && <Link to={'/train/meditate/' + tryS.id} className="card click med-try" data-testid="meditate-lesson-try">
        <Icon name="play" size={22} className="y" />
        <div style={{ flex: 1 }}><div className="kicker">Try it</div><b>{tryS.name}</b><div className="muted small">{levelLabel(tryS.level)} · {tryS.technique} · {tryS.minutes} min</div></div>
        <Icon name="chevron" size={18} />
      </Link>}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        {prev ? <Link className="link" to={'/train/meditate/learn/' + prev.id}>← {prev.title}</Link> : <span />}
        {next ? <Link className="link" to={'/train/meditate/learn/' + next.id} data-testid="meditate-lesson-next">{next.title} →</Link> : <Link className="link" to={back}>All lessons →</Link>}
      </div>
      <p className="muted small med-note"><Icon name="info" size={14} /> {MED_SAFETY_SHORT}</p>
      <CrisisCard compact />
    </div>
  </Page>;
}

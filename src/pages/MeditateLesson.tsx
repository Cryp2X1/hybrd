// /train/meditate/learn/:id — Learn to meditate lessons (plain language, sourced), each linking to a session to try.
import { Link, useParams } from 'react-router-dom';
import { LESSONS, lessonById, sessionById } from '../data/meditation';
import { MED_SAFETY_SHORT, levelLabel } from '../lib/meditate';
import { Page, Card } from '../components/ui';
import { Icon } from '../components/Icon';
import { SrcPills } from '../components/SrcPills';
import { CrisisCard } from '../components/MindBits';
import '../meditate.css';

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

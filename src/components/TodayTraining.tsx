import { Link } from 'react-router-dom';
import { Icon } from './Icon';
import { KIND_ICON, KIND_LABEL } from '../lib/trainingCalendar';
import { useWeekSuggestions } from '../lib/useCalendar';

const fmtDay = (k: string, o: Intl.DateTimeFormatOptions) => new Date(k + 'T12:00:00').toLocaleDateString(undefined, o);

/** Home: today's suggestion and the next few days, linking to the calendar. */
export function TodayTrainingCard() {
  const sug = useWeekSuggestions();
  const t = sug[0];
  if (!t) return null;
  return (
    <Link to="/train/calendar" className="card click cal-home" data-testid="home-calendar">
      <div className="card-head"><h3>Training calendar</h3><span className="link">Open →</span></div>
      <div className={`cal-home-today k-${t.done ? 'done' : t.kind}`}><Icon name={t.done ? 'check' : KIND_ICON[t.kind]} size={22} /><div><div className="kicker">Today · {t.done ? 'done' : 'suggestion'}</div><b>{t.title}</b><div className="muted small">{t.reasons[0]}</div></div></div>
      <div className="cal-home-next">{sug.slice(1, 5).map((s) => <span key={s.day} className={`k-${s.kind}`}><small>{fmtDay(s.day, { weekday: 'short' })}</small><Icon name={KIND_ICON[s.kind]} size={15} /><em>{KIND_LABEL[s.kind]}</em></span>)}</div>
    </Link>
  );
}

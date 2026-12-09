import type { Workout } from '../lib/types';

/** "Imported" label for workouts that came from a watch file (.fit / .tcx / .gpx). */
export function SourceBadge({ w }: { w: Workout }) {
  if (w.source === 'file') return <span className="src-badge">Imported{w.device ? ' · ' + w.device : ''}</span>;
  return null;
}

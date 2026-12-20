import { useMemo } from 'react';
import { useStore } from './store';
import { todayKey } from './calc';
import { activeCoachPlan, materialize, weekIndexOf, daysBetweenK } from './coach';
import { weekSuggestions, type PlannedSession } from './trainingCalendar';

/** The next 7 days of suggestions, wired to the store, today's Mind check-in and the active Coach plan. */
export function useWeekSuggestions() {
  const { data, profile } = useStore();
  const today = todayKey();
  return useMemo(() => {
    const plan = activeCoachPlan(data.coachplans);
    const planned = (day: string): PlannedSession | null => {
      if (!plan || plan.stopped) return null;
      const w = weekIndexOf(plan, day); const wd = daysBetweenK(plan.startDate, day) - w * 7;
      const slot = plan.weeks[w]?.layout[wd]; if (!slot) return null;
      const s = materialize(plan, w, slot); return s ? { name: s.name, hard: s.hard, type: s.type } : null;
    };
    const ci = data.checkins.filter((c) => !c.deleted && c.date === today).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    return weekSuggestions({ workouts: data.workouts, today, weeklySessions: profile.weeklySessions, checkin: ci?.rec ?? null, planned });
  }, [data.workouts, data.coachplans, data.checkins, profile.weeklySessions, today]);
}

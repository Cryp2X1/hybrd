// HYROX race format: the 8 stations in race order and the division loads. Kept tiny so stats code (overload
// tracking, PRs) can use it without pulling the whole program catalog into its chunk.
export const HYROX_STATIONS = [
  { exId: 'skierg', name: 'SkiErg', work: '1000 m', distanceM: 1000 },
  { exId: 'sled-push', name: 'Sled Push', work: '50 m (4 × 12.5 m)', distanceM: 50 },
  { exId: 'sled-pull', name: 'Sled Pull', work: '50 m (4 × 12.5 m)', distanceM: 50 },
  { exId: 'bbj', name: 'Burpee Broad Jumps', work: '80 m', distanceM: 80 },
  { exId: 'row', name: 'Rowing', work: '1000 m', distanceM: 1000 },
  { exId: 'farmers', name: 'Farmers Carry', work: '200 m', distanceM: 200 },
  { exId: 'sb-lunge', name: 'Sandbag Lunges', work: '100 m', distanceM: 100 },
  { exId: 'wall-ball', name: 'Wall Balls', work: '100 reps', reps: 100 },
] as const;

/** Singles division loads from the HYROX rulebook (sled weights include the sled). Check the current season rulebook before racing. */
export const HYROX_DIVISIONS = {
  'women-open': { label: 'Women Open', sledPush: '102 kg', sledPull: '78 kg', farmers: '2 × 16 kg', lunges: '10 kg', wallBall: '4 kg · 2.70 m target' },
  'men-open': { label: 'Men Open', sledPush: '152 kg', sledPull: '103 kg', farmers: '2 × 24 kg', lunges: '20 kg', wallBall: '6 kg · 3.00 m target' },
  'women-pro': { label: 'Women Pro', sledPush: '152 kg', sledPull: '103 kg', farmers: '2 × 24 kg', lunges: '20 kg', wallBall: '6 kg · 2.70 m target' },
  'men-pro': { label: 'Men Pro', sledPush: '202 kg', sledPull: '153 kg', farmers: '2 × 32 kg', lunges: '30 kg', wallBall: '9 kg · 3.00 m target' },
} as const;

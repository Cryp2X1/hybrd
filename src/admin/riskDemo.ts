// Staff console DEMO data for Bot & scam watch (Local mode only, never on a build with a backend). Clearly fake sample
// accounts with hand-written signals, so the queue, case page and actions can be previewed end to end. Real scores come
// from the database (botguard_score); the demo can't compute them because it has no activity to read.
import type { RiskFacts, RiskSettings, RiskSignal, RiskStatus } from './riskCore';
import { RISK_DEFAULTS, SIGNAL_INFO } from './riskCore';

const DAY = 86_400_000, H = 3_600_000;
export interface RiskDemoFlag {
  userId: string; signals: RiskSignal[]; status: RiskStatus; firstFlaggedAt: number; lastScoredAt: number;
  reviewedAt?: number; reviewedBy?: string | null; clearedScore?: number | null; decisionId?: string | null; reopenedAt?: number; reopenReason?: string | null;
  facts: Partial<RiskFacts>; pending?: { friendRequests: number; messageRequests: number; sessions: number };
}
export interface RiskDemoState { v: 1; settings: RiskSettings; flags: RiskDemoFlag[]; blocked: string[] }
export interface RiskDemoUser { id: string; username: string; displayName: string; email: string; ago: number; bio?: string; friends: number; posts: number }

const s = (key: string, points: number, detail?: string): RiskSignal => ({ key, points, label: SIGNAL_INFO[key]?.label || key, detail: detail ?? null });

/** Sample bot-like accounts the demo adds next to the console's existing sample people. */
export const RISK_DEMO_USERS: RiskDemoUser[] = [
  { id: 'b-amy', username: 'amy.trades8841', displayName: 'Amy | Crypto Coach', email: 'amy8841@tempmail.com', ago: 2 * DAY, bio: 'Turn $500 into $5k with my BTC plan. Telegram @amytrades', friends: 0, posts: 0 },
  { id: 'b-runclub1', username: 'runclub_deals01', displayName: 'Run Club Deals', email: 'rcd01@yopmail.com', ago: 5 * H, friends: 0, posts: 0 },
  { id: 'b-runclub2', username: 'runclub_deals02', displayName: 'Run Club Deals', email: 'rcd02@yopmail.com', ago: 5 * H, friends: 0, posts: 0 },
  { id: 'b-giftcard', username: 'gift.card.wins', displayName: 'Gift Card Wins', email: 'wins@sample.test', ago: 6 * DAY, bio: 'Free $100 gift cards for runners', friends: 0, posts: 2 },
];

export function seedRiskDemo(now: number): RiskDemoState {
  const f = (userId: string, signals: RiskSignal[], ago: number, facts: Partial<RiskFacts>, x: Partial<RiskDemoFlag> = {}): RiskDemoFlag =>
    ({ userId, signals, status: 'open', firstFlaggedAt: now - ago, lastScoredAt: now - 20 * 60_000, facts, pending: { friendRequests: 0, messageRequests: 0, sessions: 1 }, ...x });
  return {
    v: 1, settings: { ...RISK_DEFAULTS, signupBlocks: 1 }, blocked: ['b-giftcard'],
    flags: [
      f('b-amy', [
        s('reports', 30, '2 people reported this account in the last 60 days'), s('dm_crypto', 25, 'In message requests to 9 people'), s('same_message', 25, 'Identical message requests to 9 people in 7 days'),
        s('dm_contact', 20, 'In message requests to 6 people'), s('request_burst', 20, '18 in 24 hours'), s('profile_text', 20, 'Mentions another app, payments, crypto or investing'),
        s('disposable_email', 10, 'tempmail.com'), s('hit_limits', 10, 'Sent as many friend or message requests as a new account is allowed'), s('new_and_fast', 10, 'Account is 2 days old'),
        s('numbered_name', 5, '@amy.trades8841'),
      ], 26 * H, { ageDays: 2, newAccount: true, messageRequests24h: 18, messageRequests30d: 21, messageRequestsDeleted30d: 7, patternPeople: { contact: 6, payment: 0, crypto: 9, link: 2 }, sameMessagePeople: 9, spamReporters60d: 2 },
        { pending: { friendRequests: 4, messageRequests: 11, sessions: 2 } }),
      f('b-runclub1', [
        s('friend_burst', 20, '24 sent'), s('friend_ignored', 15, '1 of 22 accepted in 14 days'), s('lookalikes', 15, '1 other account named "runclub_deals…" joined within 30 minutes'),
        s('no_training', 10, 'No synced workouts or routes'), s('new_and_fast', 10, 'Account is 0 days old'), s('disposable_email', 10, 'yopmail.com'),
      ], 3 * H, { ageDays: 0, newAccount: true, friendRequests24h: 24, friendRequests14d: 24, friendRequestsAnswered14d: 22, friendRequestsAccepted14d: 1 }, { pending: { friendRequests: 21, messageRequests: 0, sessions: 1 } }),
      f('s-fakecoach', [
        s('reports', 15, '1 person reported this account in the last 60 days'), s('dm_payment', 15, 'In message requests to 2 people'), s('request_burst', 10, '7 in 24 hours'),
        s('new_and_fast', 10, 'Account is 1 day old'), s('no_training', 10, 'No synced workouts or routes'),
      ], 20 * H, { ageDays: 1, newAccount: true, messageRequests24h: 7, messageRequests30d: 7, patternPeople: { contact: 0, payment: 2, crypto: 0, link: 0 }, spamReporters60d: 1 }, { pending: { friendRequests: 0, messageRequests: 5, sessions: 1 } }),
      f('b-runclub2', [
        s('friend_burst', 20, '21 sent'), s('lookalikes', 15, '1 other account named "runclub_deals…" joined within 30 minutes'), s('disposable_email', 10, 'yopmail.com'), s('new_and_fast', 10, 'Account is 0 days old'),
      ], 3 * H, { ageDays: 0, newAccount: true, friendRequests24h: 21, friendRequests14d: 21 }, { pending: { friendRequests: 19, messageRequests: 0, sessions: 1 } }),
      f('s-fastgains', [
        s('dm_payment', 15, 'In message requests to 2 people'), s('dm_links', 10, 'In message requests to 4 people'), s('request_burst', 10, '6 in 24 hours'),
        s('requests_deleted', 10, '4 in 30 days'), s('no_training', 10, 'No synced workouts or routes'),
      ], 2 * DAY, { ageDays: 3, newAccount: true, messageRequests24h: 6, messageRequests30d: 9, messageRequestsDeleted30d: 4, patternPeople: { contact: 0, payment: 2, crypto: 0, link: 4 } }),
      f('s-pacebot', [
        s('friend_ignored', 15, '2 of 10 accepted in 14 days'), s('friend_burst', 10, '12 sent'), s('requests_deleted', 10, '3 in 30 days'), s('new_and_fast', 10, 'Account is 6 days old'),
        s('trains', -10, '22 synced workouts and routes'),
      ], 30 * H, { ageDays: 6, newAccount: true, friendRequests24h: 12, friendRequests14d: 14, friendRequestsAnswered14d: 10, friendRequestsAccepted14d: 2, workouts: 22, friends: 2 }),
      f('s-quiet', [s('friend_burst', 10, '11 sent'), s('friend_ignored', 15, '2 of 9 accepted in 14 days'), s('numbered_name', 5, '@sample.quietrunner')], 10 * DAY,
        { ageDays: 15, friendRequests24h: 11, workouts: 9, friends: 4 }, { status: 'cleared', reviewedAt: now - 9 * DAY, reviewedBy: 'demo-mod', clearedScore: 30 }),
      f('b-giftcard', [s('reports', 45, '4 people reported this account in the last 60 days'), s('dm_payment', 25, 'In message requests to 12 people'), s('same_message', 25, 'Identical message requests to 12 people in 7 days')], 5 * DAY,
        { ageDays: 6, spamReporters60d: 4, patternPeople: { contact: 0, payment: 12, crypto: 0, link: 3 }, sameMessagePeople: 12 }, { status: 'actioned', reviewedAt: now - 4 * DAY, reviewedBy: 'demo-owner', decisionId: 'ma-demo-giftcard' }),
    ],
  };
}

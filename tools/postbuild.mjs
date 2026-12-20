import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const verSrc = readFileSync(new URL('../src/lib/version.ts', import.meta.url), 'utf8');
const appVersion = verSrc.match(/export const APP_VERSION = '([^']+)'/)?.[1];
const appBuild = verSrc.match(/export const APP_BUILD = '([^']+)'/)?.[1];
if (!appVersion || !appBuild) throw new Error('postbuild: could not read APP_VERSION / APP_BUILD from src/lib/version.ts');
// GitHub Pages SPA support: 404.html fallback for dynamic URLs, plus real index.html copies for the
// main routes so deep links and home-screen launches return HTTP 200.
const ROUTES = ['legal', 'legal/terms', 'legal/privacy', 'legal/health-data', 'legal/disclaimer', 'legal/dmca', 'legal/delete-account', 'train', 'train/log', 'train/calendar', 'train/ultra', 'train/ultra/setup', 'train/meditate', 'record', 'routes', 'timers', 'fuel', 'fuel/add', 'fuel/calculator', 'fuel/weight-loss', 'fuel/weight-loss/setup', 'fuel/fasting', 'fuel/fasting/setup', 'fuel/sleep', 'fuel/sleep/setup', 'mind', 'mind/setup', 'mind/help', 'progress', 'challenges', 'burn', 'score', 'coach', 'coach/start',
  'social', 'social/new', 'social/post', 'social/friends', 'social/notifications', 'social/saved', 'social/profile', 'social/setup', 'social/rules', 'invite', 'messages', 'messages/chat', 'messages/new', 'messages/settings',
  'me', 'me/gallery', 'me/account', 'me/data', 'me/help', 'me/devices', 'me/import', 'a',
  'settings', 'settings/account', 'settings/profile', 'settings/privacy', 'settings/safety', 'settings/units', 'settings/recording', 'settings/notifications', 'settings/goals', 'settings/devices', 'settings/messages', 'settings/appearance', 'settings/data', 'settings/help', 'settings/about', 'sign-in', 'sign-up', 'forgot', 'reset-password',
  'safety/guidelines', 'safety/reporting', 'safety/time-off', 'safety/delete', 'moderation',
  'help/report-problem', 'help/misconduct', 'help/requests', 'admin'];
copyFileSync('dist/index.html', 'dist/404.html');
for (const r of ROUTES) { mkdirSync(`dist/${r}`, { recursive: true }); copyFileSync('dist/index.html', `dist/${r}/index.html`); }
writeFileSync('dist/.nojekyll', '');
writeFileSync('dist/version.json', JSON.stringify({ version: appVersion, build: appBuild, builtAt: new Date().toISOString() }) + '\n');
console.log(`postbuild: 404.html, ${ROUTES.length} route copies, .nojekyll, version.json ${appBuild}`);

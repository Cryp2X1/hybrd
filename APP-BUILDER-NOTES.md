# App Builder notes — Hybrid Fit PWA

Product and UX notes for José. Written 14 Nov 2026 (America/New_York) against current Apple/WebKit docs (2025–2026). **Do not treat this as a spec to implement blindly mid-build** — it is a prioritized idea and gotcha list.

**Source I actually saw:** as of this writing the mid-build tree only contained `tools/build_foods.py` and `public/data/foods-usda.json` (USDA FoodData Central, SR Legacy, April 2018, per 100 g, with portion sizes). Suggestions below assume the brief: Vite + React + TypeScript PWA, Supabase auth (login, change password, change email) plus a local/offline mode, GitHub Pages, Leaflet GPS, timers, nutrition, and a Hybrid Score. Brand matches Discipline Reset: `#0a0a0a` background, white, `#FFE600` accent, Anton (heavy condensed) headlines.

**Hard rules:** no medical claims, no invented stats/testimonials, no “guaranteed results.” Calorie, TDEE, and pace numbers must be labeled **estimates**.

---

## 1. What would make it unique

Most fitness PWAs are generic loggers. The wedge is **honest hybrid training**: one place for calisthenics, cardio, and HYROX-style mixed work, with a score you can explain, and Discipline Reset’s accountability tone — not another black-box “AI coach.”

### 1.1 Transparent Hybrid Score (highest product priority)

Three axes, not a mysterious single number:

| Axis | What it reflects | Example inputs (user’s own recent work) |
| --- | --- | --- |
| **Strength** | Force / bodyweight skill | Pull-ups, push-ups, squats/lunges, loaded carries, wall balls |
| **Endurance** | Steady aerobic work | Run/walk/ride time-trials (e.g. 5K), longer easy efforts |
| **Engine** | Mixed work capacity | HYROX sims, bricks, AMRAPs, EMOMs after a run |

**Implementation hints**

- **Explain every number.** Tapping a score opens the formula, the sessions used, and the dates. If Engine is low: “Engine is behind Strength because your last 3 mixed sessions are slower than your 8-week best. Try a 30-min run + wall-ball brick.”
- **No fake precision.** Use whole numbers or three bars, never “87.42.” If an axis has fewer than *N* qualifying sessions in the last 28–42 days, show “Not enough data” instead of a guess.
- **Compare the athlete to themselves**, not to invented “elite percentiles” unless you later license a real dataset.
- **Time decay.** Sessions older than ~6–8 weeks count less so a stale PR cannot prop up the score.
- **Balance is the hook.** A composite (optional, integer 0–100, only when all three axes are populated) should reward even development. A huge Strength / weak Engine gap is the insight, not a vanity total.
- Store the formula version next to each saved score so you can change weights later without rewriting history.

### 1.2 HYROX station splits and simulation mode

This is the feature gym apps usually skip.

- **Race clock + 8 stations + 8 × 1 km runs**, with per-station and per-run splits, transition time, and a simple pace band (ahead / on / behind a *user-set* target — do not invent official cutoff times).
- **Simulation modes:** single station, station + run “brick,” or full sim. Indoor (no GPS) and outdoor (GPS on the runs) variants.
- **Split board** after the session: yellow highlight on the slowest station vs the athlete’s own last sim. That feeds weakness suggestions.
- Allow manual splits (tap “lap”) when a SkiErg/rower is not connected — do not depend on Bluetooth sensors for v1.

### 1.3 Brick / hybrid session builder

A visual builder, not a form: **A → transition → B** (e.g. 5 km run + 50 burpee broad jumps + 1 km walk-down). Presets for:

- Run / ride / walk + calisthenics
- HYROX station + run repeats
- Engine day (short intervals) vs long aerobic + easy strength

Show total estimated duration up front. Keep the in-session UI on one screen (timer + current block + next block). Save as a reusable template.

### 1.4 Discipline Reset–style streaks and accountability

Same voice as the workbook: direct, no shame, start-again is allowed.

- Daily “did the work” check-in (workout *or* a planned rest day both count — rest should be a first-class log, or streaks punish recovery).
- Streak + weekly consistency bar, Anton headline, `#FFE600` on the current day.
- Missed a day: one-tap **Reset and start today**, no lecture.
- Optional reminder via Web Push **only after the app is on the Home Screen** (see §3.6). Never spam; one reminder window the user chooses.
- Local-first: streaks must work with no account.

### 1.5 Weakness targeting (suggestions, not prescriptions)

From the Score and recent splits, offer 1–3 **suggested sessions**, clearly labeled as training ideas, not medical or coaching advice.

- Engine lagging → a short HYROX brick or EMOM after an easy run.
- Endurance lagging → a time-on-feet session at easy effort.
- Strength lagging → a calisthenics density session.

If data is thin, say so and suggest a baseline test (e.g. a 20-min AMRAP, a 5K, a max-strict pull-up set) rather than inventing a plan.

### 1.6 PR board

A single board: PRs by movement, distance, and HYROX station. Date, value, and a small sparkline. Offline, instant, no social feed required. A “since 8 weeks ago” filter keeps it honest with the Score decay.

### 1.7 Offline-first (and nutrition estimates)

You already have a local USDA SR Legacy food table (`kcal`, macros, fiber, sugar, sodium, portion + grams, `fdc_id`, per 100 g). Use it.

- **IndexedDB is the source of truth** for workouts, GPS tracks, logs, and food diary. Supabase is a signed-in sync layer, not a requirement to train.
- Food search must work offline from the bundled JSON (or a slimmed IndexedDB index). Prefer portion-based entry (“1 medium banana”) over raw grams, but keep grams available.
- **Label every energy figure as an estimate.** USDA values are averages; TDEE/calorie targets (e.g. Mifflin–St Jeor × activity factor) are estimates; GPS-derived calorie burn is a rough estimate — show “Est.” in the UI, never “you burned 732 kcal.”
- Do not diagnose, treat, or promise body-composition outcomes. No supplement or medical guidance.

---

## 2. Mobile UX for GPS tracking and timers in the browser

The session screen *is* the product on a run or AMRAP. Design it for a bouncing phone, one thumb, and a glance in sunlight.

### 2.1 Glanceable, one-handed session UI

- **One primary number**, huge (Anton, white on `#0a0a0a`): elapsed time *or* distance, user-pickable. Secondary row: distance / pace / split — high contrast, not tiny captions.
- `#FFE600` only for the live state, the hold-to-stop ring, and alerts (off-pace, auto-paused).
- Controls in the **thumb zone** (bottom, above `env(safe-area-inset-bottom)`): Lap | Pause | Hold-to-Stop. Minimum ~56–64 px targets, plenty of gap.
- **Lock / press-and-hold to stop** (800–1000 ms) with a visible progress ring. A single tap must never end a run. Optional 4-digit unlock if the phone is in a pocket/armband and is getting palm taps.
- Keep the map **off by default** during the activity (see §2.5). A “Show map” toggle is enough; the live screen is numbers + cues.
- After stop: summary first (time, distance, pace, Hybrid Score impact), map of the path second.

### 2.2 Cues, countdowns, interval builders

- **3–2–1 countdown** before start and before each work interval, with audio beeps.
- Interval builder: **EMOM, AMRAP, Tabata, custom (work/rest × rounds), HYROX race clock** (station + run list). Show *this interval* and *what’s next*.
- Audio is the primary cue. **Do not rely on `navigator.vibrate()`** — iOS Safari has no Vibration API. Feature-detect and use vibration only as a bonus on Android.
- **Unlock audio on the Start tap** (see §3.7). Use one shared `AudioContext` or one `HTMLAudioElement`; call `context.resume()` / `audio.play()` inside that gesture, then beep from the already-unlocked context.
- Interval boundary: short beep; last 3 seconds of work/rest: distinct beep; errors (GPS lost): a different tone + on-screen banner, not a modal.

### 2.3 Drift-free timing and crash recovery

- **Timestamps are the source of truth**, not `setInterval` tick counts. Store `startedAt`, `pausedAt`, `accumulatedPauseMs`. Displayed time = `now - startedAt - accumulatedPauseMs`.
- Use `setInterval` / `requestAnimationFrame` only to refresh the UI (~100–250 ms). On `visibilitychange`, recompute from timestamps so a backgrounded tab does not “lose” minutes in the display (the clock can still be correct even if GPS was not — be honest about that; see §3.2).
- **Persist the active session continuously** to IndexedDB (fallback: `localStorage` for a tiny pointer + last snapshot):
  - timer metadata on every pause/resume/lap
  - GPS points batched every 1–2 s (and immediately on pause/stop)
- On launch, if an unfinished session exists, show **Resume session** (time already elapsed, last point, “GPS was paused while the screen was off” if a gap was recorded). Never silently discard. Offer Discard with a confirm.

### 2.4 GPS quality, distance, auto-pause, battery

- Request location **only from the Start / Enable GPS control**, with `enableHighAccuracy: true` for outdoor run/ride. Explain why in one line before the system prompt.
- **Accuracy filter:** drop points with `accuracy` worse than ~30–40 m (tunable). Drop 0,0, identical repeats, and implausible jumps (e.g. > 100 m in 1 s).
- **Smooth the display** (exponential moving average or a short Kalman on lat/lng) so the pace number does not jitter. Compute **distance from filtered (not heavily smoothed) points** with haversine:

```js
// d = 2R arcsin(sqrt(haversin(Δφ) + cos φ1 cos φ2 haversin(Δλ)))
// R = 6371000 m; φ, λ in radians
```

- **Auto-pause** when filtered speed stays near 0 for ~8–10 s (higher threshold for walking). Auto-resume on movement. Show a clear AUTO-PAUSED state. Let the user disable it for intervals / traffic lights.
- **Gap handling:** if `timestamp` jumps (screen locked, app backgrounded), do **not** draw a straight line across the gap and do **not** add that haversine to distance. Record a gap, split the polyline, and say “tracking paused for 4:12.”
- Battery: no map tiles or Leaflet during the run by default; consider a slightly lower watch rate when accuracy is already good; stop `watchPosition` when the user pauses; offer an indoor / treadmill mode that is timer-only (no GPS).
- Calorie estimates from distance/time, if shown at all, get an **Est.** label and a “very approximate” footnote.

### 2.5 Leaflet, tiles, and OSM policy

Official OSMF raster policy ([Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)):

- Use `https://tile.openstreetmap.org/{z}/{x}/{y}.png` (not the old `a/b/c` subdomains).
- **Visible attribution** on the map, always, not behind a toggle: © OpenStreetMap contributors.
- Honor cache headers (browsers already do). **Do not** build “download this city for offline” or pre-seed z14+ tiles — bulk/offline use of `tile.openstreetmap.org` is **prohibited**.
- Do not send `Cache-Control: no-cache` / strip `Referer`. Avoid a site-wide `Referrer-Policy` that blanks the Referer on tile requests.
- If you need real offline maps later, use self-hosted tiles or a provider that explicitly allows packaging — not OSMF’s public raster.

**Practical default:** map off during the activity; after stop, render the path once and let the browser cache the few tiles for that viewport. A short look-ahead while the user pans the summary map is fine; prefetching a whole city is not.

---

## 3. iOS Safari / Home Screen PWA gotchas

Verified against Apple and WebKit docs current as of late 2025 / 2026. iOS is the hard path; treat these as product requirements, not polish.

### 3.1 Geolocation needs HTTPS + permission (and a user gesture)

- The Geolocation API is a **secure context** (HTTPS or localhost). GitHub Pages is fine; `http://` LAN previews are not, except localhost. ([MDN: Geolocation API](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API), [W3C Geolocation](https://www.w3.org/TR/geolocation/))
- The user must grant permission. Call `getCurrentPosition` / `watchPosition` from a **direct tap** (Start), never on page load. Handle `PERMISSION_DENIED` with Settings guidance (Safari vs the Home Screen app are different — §3.4).
- Prefer a short pre-prompt (“We use GPS only during a run, on this device”) then the system dialog.

### 3.2 No background geolocation — tracking pauses when the screen locks

WebKit has **not** implemented background geolocation for the web (“Geolocation Sensor (background geolocation)” is listed as deliberately unimplemented). ([Tracking Prevention in WebKit](https://webkit.org/tracking-prevention/))

When the screen locks, the app is backgrounded, or the PWA is swapped away, JavaScript is suspended and `watchPosition` stops. There is no web equivalent of native “Always” / background location.

**Mitigations (do all of them):**

1. Request a **Screen Wake Lock** while a session is running, and show a persistent “Keep this screen on — iPhone cannot track GPS with the screen locked.”
2. Detect gaps on resume (§2.4) and tell the user what was lost.
3. Offer armband / bike-mount guidance and a “screen dimmed but awake” state (wake lock holds the screen on; you can still use a dark, glanceable UI).
4. Never market “tracks in your pocket with the phone locked.” That is a native-app capability, not a PWA one.

### 3.3 Screen Wake Lock: iOS 16.4 API, broken in Home Screen apps until 18.4

- `navigator.wakeLock.request('screen')` shipped in Safari 16.4. ([MDN: Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API))
- On **iOS / iPadOS 16.4–18.3**, the API appeared to work in a Safari tab but **had no effect in Home Screen web apps** ([WebKit bug 254545](https://bugs.webkit.org/show_bug.cgi?id=254545)).
- **Fixed in iOS / iPadOS 18.4** (shipped 31 Mar 2025). Official note: “The Screen Wake Lock API now also works in Home Screen Web Apps.” ([WebKit: Safari 18.4](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/), [Safari 18.4 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-18_4-release-notes))

**Implementation hints**

```js
let sentinel;
async function armWakeLock() {
  try { sentinel = await navigator.wakeLock.request('screen'); }
  catch { /* unsupported, denied, or low-power mode */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && sessionIsRunning) armWakeLock();
});
```

- The lock is **released whenever the document is hidden**; you must re-request on `visibilitychange`. A wake lock does **not** survive a locked screen / app switch, and it does not enable background GPS.
- Feature-detect. If the lock fails in a standalone PWA on < 18.4, keep the warning banner up. `try/catch` — low battery and Low Power Mode can reject the request.
- Show a small “Screen will stay on” indicator and a way to turn it off.

### 3.4 Install path: no `beforeinstallprompt`; Safari tab ≠ Home Screen app

- iOS has **no** `beforeinstallprompt` and no install button API. Installation is **Share → Add to Home Screen** (Safari or another browser’s Share sheet). On **iOS 26 / iPadOS 26**, added sites open as a web app **by default**; the user can turn off “Open as Web App” to get a bookmark instead. There are “zero requirements for installability,” but a manifest still supplies name, icons, `display`, and `start_url`. ([WebKit: Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/))
- On **iOS 16.4–18**, `display: "standalone"` (or `fullscreen`) — or the legacy `apple-mobile-web-app-capable` meta — is what makes the icon a real web app rather than a Safari bookmark. Keep both the manifest and the meta tag.
- **Ship a custom install sheet** (Safari-only hint, with Share icon + “Add to Home Screen” steps). Detect `window.navigator.standalone === true` or `display-mode: standalone` to hide it once installed.
- **Storage and permissions are isolated.** A Home Screen web app’s website data is kept separate from Safari, and the domain is exempt from ITP’s 7-day cap (see §3.5). ([Tracking Prevention in WebKit](https://webkit.org/tracking-prevention/)) Location, notifications, and the Supabase session in a Safari tab will **not** reliably carry into the icon. Plan for a second login / second GPS prompt the first time the user opens the icon. Say this in the install sheet: “Add to Home Screen so your training log is not wiped, then sign in once inside the app.”

### 3.5 Storage eviction (7-day ITP rule)

If the user only uses the site in a **Safari tab**, ITP deletes script-writable storage after **7 days of Safari use without interaction** with the site: IndexedDB, localStorage, sessionStorage, service worker registrations and cache. ([Tracking Prevention in WebKit](https://webkit.org/tracking-prevention/))

**Home Screen web apps are exempt** from that 7-day cap, and their data is isolated from Safari. This is the main product reason to push install hard for an offline-first trainer. Still back up to Supabase when the user has an account, and do not promise that a never-installed Safari tab will keep years of logs.

### 3.6 Web Push only for installed PWAs (16.4+)

On iOS / iPadOS, Web Push, Notifications, and Badging work in **Home Screen web apps from 16.4 on**, after a user-gesture permission request. They do **not** work in a Safari tab. ([Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [Apple: Sending web push notifications in web apps and browsers](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers))

- Ask only after install, from a “Remind me to train” control — never on first launch.
- `userVisibleOnly: true`. Safari can revoke permission if push events are silent.
- Declarative Web Push also exists as of iOS 18.4 for Home Screen apps; not required for v1.
- No Apple Developer Program membership is required for Web Push.

### 3.7 Audio autoplay

iOS will not autoplay unmuted audio. Unlock on the first user tap (Start / Enable sounds): `audioContext.resume()` or `audio.play()` on a persistent element created up front. Later beeps reuse that context. A `new Audio()` created outside a gesture will be silent. ([MDN: Autoplay guide](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay))

### 3.8 GitHub Pages: `base`, `start_url`, `scope`, service worker

Project Pages live at `https://<user>.github.io/<repo>/`, not the domain root. Mismatched paths are the usual “PWA doesn’t install / SW never controls the page / white screen” failure.

- Vite: `base: '/<repo>/'` (or `./` only if you are sure all assets are relative).
- Manifest: `"start_url": "./"` (or `"/<repo>/"`), `"scope": "/<repo>/"`, `"id"` stable and under that scope, `"display": "standalone"`. **Do not** use `start_url: "/"` or a service worker at `/sw.js`.
- Register the worker with the same prefix, e.g. `register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })`.
- If you use `vite-plugin-pwa` / Workbox, configure `base` and `navigateFallback` for the repo subpath.
- Prefer **BrowserRouter + a GitHub Pages SPA fallback** (`404.html` copying `index.html`, or the standard redirect trick) so auth query params survive. HashRouter works without a fallback but collides with auth hashes (§3.9).

### 3.9 Supabase auth redirects vs GitHub Pages and HashRouter

Configure **Site URL** and exact **Redirect URLs** for production and local, including the repo subpath and trailing slash. ([Supabase: Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls))

Examples to allow:

- `http://localhost:5173/**`
- `https://<user>.github.io/<repo>`
- `https://<user>.github.io/<repo>/**`

Pass that exact origin as `redirectTo` on login, email change, and password recovery. Set Site URL to the production Pages URL (not `http://localhost:3000`).

**Hash collisions:** implicit/session links often return tokens in the URL hash (`#access_token=...` or `#error=...`). `HashRouter` also owns the hash (`#/login`). Those two will fight. Prefer:

- **PKCE** (`flowType: 'pkce'`) so the return is a query string (`?code=`), which the client exchanges with the stored `code_verifier`, **and**
- **BrowserRouter** (with the 404 fallback), **or** a dedicated redirect landing URL with **no hash route** (e.g. `https://<user>.github.io/<repo>/`) that parses the session then navigates into the app.

Email templates that change password or email must use a `redirectTo` that is on the allow list. Test all three: magic/login link, change email, change password, on both localhost and Pages.

### 3.10 Safe areas, `100vh`, icons, status bar

- Viewport: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.
- **Do not use `100vh` alone** for full-height shells — on iOS it does not match the visible viewport. Use `100dvh` (and `100svh` for “stable while chrome shows”) with a `100vh` fallback.
- Pad with `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` so timers and hold-to-stop are not under the status bar, Dynamic Island, or home indicator.
- `theme-color` = `#0a0a0a`.
- Status bar: `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">` so the dark chrome sits over the `#0a0a0a` background. This only applies in standalone. ([Configuring Web Applications](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html))
- Icons: `<link rel="apple-touch-icon" sizes="180x180" href="...">` (apple-touch-icon takes precedence over manifest icons on iOS). Also ship 192 / 512 in the manifest. Add `apple-mobile-web-app-title` (short name) and `apple-mobile-web-app-capable` = `yes`.
- Optional `apple-touch-startup-image` — otherwise iOS may flash a screenshot of the last launch.

---

## 4. Suggested next steps (priority order)

1. **Offline core first.** IndexedDB as source of truth; resume-safe timer + session persistence; USDA food search already bundled — wire logging to it and stamp “Est.” on every calorie figure.
2. **PWA plumbing for GitHub Pages.** Correct `base` / manifest `start_url` + `scope` / service worker scope; `apple-touch-icon`, status-bar and viewport-fit meta; BrowserRouter + 404 fallback; install instruction sheet (no `beforeinstallprompt`).
3. **Supabase auth on Pages.** Exact redirect allow list, PKCE, test login / change email / change password on localhost and on the Pages URL, including the first open from the Home Screen icon (separate storage).
4. **Session UX.** Glanceable timer, hold-to-stop, audio unlock on Start, EMOM/AMRAP/Tabata/HYROX interval builder, timestamp-based clock.
5. **GPS v1 with honest limits.** User-gesture permission, accuracy filter, haversine, auto-pause, gap handling, wake lock + “keep the screen on” banner, map off during the run, OSM attribution, no tile prefetch.
6. **Hybrid Score v1.** Three axes, visible formula, no fake precision, “not enough data” states, self-comparison only.
7. **HYROX sim + brick builder + PR board + weakness suggestions** on top of the score and splits.
8. **Streaks / reminders.** Local streaks that respect rest days; Web Push only after Home Screen install, opt-in, one quiet window.
9. **Account sync (when signed in).** Conflict-safe merge of IDB ↔ Supabase; local mode remains fully usable signed out.
10. **Do not** sign up for stores, pay for accounts, or promise background tracking / medical outcomes. If a native wrapper is ever needed, it would be for locked-phone GPS — that is a later, explicit decision.

---

## Sources

- [MDN: Geolocation API](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API) — secure context, user permission
- [W3C Geolocation Standard](https://www.w3.org/TR/geolocation/)
- [Tracking Prevention in WebKit](https://webkit.org/tracking-prevention/) — no background geolocation; 7-day script-writable storage cap; Home Screen apps isolated and exempt
- [WebKit bug 254545](https://bugs.webkit.org/show_bug.cgi?id=254545) — Wake Lock ineffective in Home Screen web apps until 18.4
- [WebKit: Safari 18.4 features](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/) (31 Mar 2025) — Wake Lock fixed for Home Screen web apps; Declarative Web Push for installed apps
- [Safari 18.4 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-18_4-release-notes)
- [MDN: Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API)
- [WebKit: Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) (16.4+, installed only)
- [Apple: Sending web push notifications in web apps and browsers](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
- [WebKit: Safari 26.0 features](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/) (15 Sep 2025) — every site added to the Home Screen opens as a web app by default
- [Apple: Configuring Web Applications](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html) — apple-touch-icon, capable, status-bar-style
- [MDN: Autoplay guide for media and Web Audio](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)
- [MDN: Navigator.vibrate()](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/vibrate) — not available in iOS Safari
- [OSMF Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)
- [Supabase: Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

## Weight-loss programs (Fuel › Weight loss)
- Pure logic in `src/lib/wl.ts` (screen, computeWL, buildWeek/solveDay, groceryList, weightTrend, suggest); catalog = `src/data/planCatalog.ts` (recipes.json planner meta + `plan-foods.json`, rebuilt by `python3 tools/build_plan_foods.py`).
- Pages: `src/pages/WeightLoss.tsx` (`?tab=plan|week|grocery|progress|research`) and `src/pages/WeightLossSetup.tsx`. Entry: `src/components/WLCard.tsx` on Home and Fuel. Fuel/Home targets via `src/lib/fuelTargets.ts` (plan target when "Use in Fuel" is on; burn is not added on top).
- Collection `wlplans` → table `wl_plans`; weigh-ins reuse `body`. Newest non-deleted plan is active.
- Safety levels: stop (under 18, pregnant, breastfeeding, ED history) / maintain (BMI < 18.5) / gentle (diabetes, medical, BMI < 20). Suggestions never auto-apply.
- Tests `tools/test-wl.ts`; screenshots `tools/shoot-wl.mjs`. Routes `fuel/weight-loss(/setup)` are in `tools/postbuild.mjs`.


## HYBRD Coach (`/coach`)

- Files: `src/lib/coach.ts` (pure, deterministic generator + check-in rules + "why"), `src/pages/CoachSetup.tsx` (intake), `src/pages/Coach.tsx` (plan / weeks / food / why / check-in), `src/components/CoachCard.tsx` (Home, Train, Fuel), `src/lib/entitlements.ts`. Logger accepts `?coach=<planId>&w=<week>&d=<weekday>` and saves with source `coach:<id>:<w>:<wd>`.
- Not AI: no model, no server, no API cost. Same answers + seed → same plan. UI copy says "rule-based planner … not AI, and not medical advice".
- Storage: collection `coachplans` → table `coach_plans` (same row shape and RLS as the other tables; `supabase/schema.sql` is idempotent). Newest non-deleted plan is active. The plan stores slots + per-week layout/volume/adjustment; sessions are materialized on the fly, so edits, check-ins and pain swaps stay consistent.
- Level rules: strength Expert = 30+ push-ups, 12+ pull-ups and 1+ year; Intermediate = 12+ push-ups and 3+ pull-ups (or 20+ push-ups with no bar). Endurance Expert = 10K with 5K ≤ 25 min and 1+ year; Intermediate = 5K/10K (5K < 35 min) or a mile ≤ 9 min. Caps: new → Beginner; pregnant → Beginner; injury, medical/diabetes or under 18 → Intermediate. Goal picks which level drives the plan; HYROX/brick/HIIT use the lower of the two.
- Swaps: equipment needs per exercise (gym implies bar/dumbbells/bike/treadmill); injury avoid-lists per area; ordered alternatives searched breadth-first, then a safe category fallback; regressions for < 5 push-ups (incline) and 0 pull-ups (Australian rows). Knee issues turn runs into rides/walks except for run-race goals (unless pain is reported in a check-in).
- Schedule: days spread so hard sessions are never back to back (when possible), strength never the day before quality/long work, long session last; volume 1 → 1.05 → 1.1 → 0.7 (deload) and repeats; races of 6+ weeks end with a taper; HYROX race plans place a sim in the last build week of each block. Minutes are a hard cap.
- Check-ins (applied to next week, logged in the changelog): sharp or repeat pain → deload + see a physio/doctor; any pain → swaps for that area + hold; too hard with low energy / high soreness / < 50% done → ~25% lighter; too hard or < 50% done → hold (twice → suggest fewer days); too easy with ≥ 75% done → +5%, twice in a row → next level.
- Nutrition: reuses `wl.ts` (screen, computeWL, buildWeek, exclusions). Fat loss → WL targets; muscle → maintenance + 250 kcal (+150 Expert, none if BMI ≥ 30); otherwise maintenance. Under 18 / pregnancy / breastfeeding / eating disorder → no calorie numbers. PAR-Q positive → no plan at all. Fuel target precedence: weight-loss plan → coach plan (if "Use in Fuel") → profile.

### Premium later (not built — everything is free now)

- `src/lib/entitlements.ts` lists every coach feature (`coach.plan`, `coach.regenerate`, `coach.edit`, `coach.checkin`, `coach.nutrition`, `coach.mealplan`, `coach.why`) with `free: true`, and the UI already asks `can(feature)` before showing them. No paywall, prices or "Premium" badges are shown anywhere.
- To launch a tier later: flip chosen features to `free: false`, make `getEntitlements()` read a server-verified entitlement (e.g. a `entitlements` table written only by a Stripe or RevenueCat webhook — never trust a client flag), and add the upgrade screen where `can()` returns false. Keep existing users' plans readable (gate creation/edits, not access to data they made). Check app-store rules if it ships as a native wrapper (in-app purchase requirements).

## Fasting (Fuel › Fasting, `/fuel/fasting`)

- Files: `src/lib/fasting.ts` (pure: protocols, `screen`, `allowedProtocols`, `recommend`, `placeWindow`, timer math, `STAGES`, streaks, week view), `src/data/fastingContent.ts` (Research + Tips copy, each item with source ids), sources `fast-*` in `src/data/sources.ts` (29 new; Research tab lists 36 incl. reused `wl-lowe`, `wl-liu`, `wl-issn-diets`, `issn-protein`, `issn-timing`, `acsm-fluid`, `nasem-water`, `acsm2016`, `wl-helms-protein`). Pages `src/pages/Fasting.tsx` (`?tab=timer|plans|history|tips|research`) and `src/pages/FastingSetup.tsx` (5-step check). Entry `src/components/FastingCard.tsx` on Home and Fuel (setup prompt → live ring → eating-window status); Fuel tab "Fasting" navigates to the route. Shared `src/lib/useNow.ts`, `src/components/SrcPills.tsx`.
- Storage: logs in collection `fasts` → table `fasting_logs` (same row shape/RLS; `day` = local start date). Kinds: `timed` (start/end/targetH) and `lowcal` (5:2 / ADF day, id `low-YYYY-MM-DD`). The plan lives on the profile (`profile.fasting`: quiz, protocol, window, lowDays, level) so it syncs with `profiles`.
- Protocols (9): 12:12, 14:10 (beginner) · 16:8, early 8 h, 5:2 (intermediate) · 18:6, 20:4, modified ADF, 24 h once a week (advanced). Nothing over 24 h; the timer warns past 24 h. 20:4 is never auto-recommended.
- Safety: stop (no plan, no timer) for under 18, pregnant, breastfeeding, eating-disorder history, type 1, type 2 on insulin/sulfonylurea, BMI < 18.5. Caution (must tick "I'll check with my doctor"; beginner patterns only) for diabetes tablets / diet-only type 2, meds that need food or lower glucose/BP, heart disease (daily windows ≥ 10 h only), kidney disease, low BP/fainting, osteoporosis/falls risk. Any diabetes other than prediabetes → no low-calorie-day protocols. If re-screening returns "stop", the saved plan is switched off (`level: 'stop'`) and a running fast is ended.
- Levels: never fasted → beginner; tried → up to intermediate; regular (16:8+ for 4+ weeks) → advanced. Timer fast-length chips are capped at the longest protocol the person may use.
- Recommendation: beginner → 14:10 (start 12:12, per de Cabo & Mattson NEJM gradual plan); tried → 16:8 (14:10 if performance goal, 5+ training days or hard sessions); regular → 16:8 (weight or heavy training) or 18:6; health goal + morning/midday training or early riser → early 8 h; weekly preference + weight goal + light training → 5:2. Weight-goal copy always says fasting matched, didn't beat, calorie control.
- Window placement (`placeWindow`): works in minutes-since-waking (night shifts / midnight-crossing windows OK). Must contain the post-workout meal (session end + 30 min) and, for hard or > 60 min sessions, a pre-workout meal 2 h before; first meal ≥ 1 h after waking, last ≥ 1 h before bed, preferring to finish ~3 h before bed (7:00–23:00 → 16:8 = 12:00–20:00). Early TRE takes the earliest valid window. Notes explain trade-offs.
- Tie-ins: protein per meal from `fuelTargets` (`proteinPlan`: meals = 2–4 by window length); water target; 5:2 low day = 500 (women) / 600 (men) kcal (Hopkins), ADF = 25% of TDEE (`computeTargets().tdee`), compared with today's logged food.
- Stage copy is deliberately hedged (switch "typically beyond ~12 h", autophagy "animal and cell studies; human data early; no set hour"). Tests guard this wording.
- Entitlements: `fasting.plan`, `fasting.timer`, `fasting.history`, `fasting.research` — all `free: true`.
- Tests `tools/test-fasting.ts` (90 checks); screenshots `tools/shoot-fasting.mjs`. Routes `fuel/fasting(/setup)` added to `tools/postbuild.mjs`.
- Known limits: no notifications when the goal is reached (would need Web Push, installed-PWA only on iOS); timer is timestamp-based so it survives closing the app; no Apple Health / glucose / ketone data; 12:12 and once-weekly 24 h have little direct trial evidence (labelled "Limited evidence").

---

## Profile photo & Gallery (Me) — built 16 Nov 2026

**What it is:** a profile picture (shown in the Me header, mobile top bar, bottom-nav "Me" tab, desktop sidebar and the Home greeting; initials fallback) and a private photo Gallery at `/me/gallery` for progress / training photos. No sharing, no public feed. All features are `free: true` in `src/lib/entitlements.ts` (`profile.avatar`, `gallery.photos`, `gallery.download`, `gallery.compare`).

**Files**
- `src/lib/media.ts` — pure, unit-tested: `fitWithin` / `fitPixels` (≤ 16 MP so iOS canvas works), avatar `cropRect` / `clampOffset`, JPEG `readExif` (DateTimeOriginal, GPS present?), `stripJpegMetadata` / `stripPngMetadata`, `checkFile` (types + caps), `pickDate`, `filterItems` / `tagCounts`, `usage` / `fmtBytes`, `downloadName`, store-only `makeZip` + `crc32`, `initials`.
- `src/lib/gallery.tsx` — `MediaProvider` (in `main.tsx`, inside `StoreProvider`): canvas re-encode (`preparePhoto`, `renderAvatar`), IndexedDB blob store `hybrd-media/blobs` (keys `g:<id>:orig|disp|thumb`, `avatar:<ns>`), object-URL cache, downloads, Supabase Storage sync.
- `src/components/Avatar.tsx` — `Avatar`, `AvatarEditor` (drag, pinch, wheel, slider; circular mask; 512 px WebP/JPEG), `ProfilePhotoCard`, `GalleryPreview`.
- `src/pages/Gallery.tsx` — grid by month + tag filter (`?tag=progress|training|other`), upload sheet (caption, tag, date, "tag all"), full-screen viewer (swipe, ← →, Esc, edit details), multi-select, download (single original or ZIP), delete with confirm, before/after compare (exactly 2 selected; days apart).

**Processing rules**
- Accepts JPEG, PNG, WebP, HEIC/HEIF. HEIC works where the browser decodes it (Safari; iOS file pickers usually hand over JPEG anyway); otherwise a friendly error with the iPhone "Most Compatible" tip. SVG / GIF / video / PDF refused.
- Every image is decoded (EXIF orientation applied) and re-encoded via canvas, so **all metadata incl. GPS is dropped**; a byte-level strip runs on the output as belt-and-braces. Upload sheet tells the user when GPS was found ("location removed").
- Three copies per photo: **original** (full resolution ≤ 16 MP, JPEG q 0.92 or PNG kept as PNG, ≤ 10 MB — larger ones are re-encoded down with a warning; > 40 MB refused), **display** 1600 px WebP q 0.82, **thumb** 480 px WebP. WebP falls back to JPEG where the browser can't encode it.
- Date = EXIF DateTimeOriginal → file modified date (if not "just now") → today; editable.
- Max 30 files per batch. `navigator.storage.persist()` is requested after the first save; Gallery shows "N photos · X MB" and the browser's free quota.

**Data / sync**
- Metadata is a normal store collection `gallery` (`GalleryItem`, synced to table `gallery_items` like every other collection). Blobs never go into the JSON store or export.
- Signed in: background upload of thumb → disp → orig to the private bucket `user-media` at `<uid>/gallery/<id>/<kind>.<ext>`, then the row gets `remote` paths. Other devices fetch thumbnails lazily and the original only on download. Avatar → `<uid>/avatar.<ext>`, path saved in `profile.avatar.path` and `profiles.avatar_url` (a storage path, not a public URL). Deletes remove storage objects (queued in IDB if offline).
- `supabase/schema.sql` (safe to re-run): `gallery_items` table + RLS, `profiles.avatar_url`, private bucket (10 MB, jpeg/png/webp only) and four `storage.objects` policies where `(storage.foldername(name))[1] = auth.uid()`. Documented in `SETUP.md` §2 and §10.
- "Delete all data" (Me › Your data) also deletes photos and the avatar. JSON export notes that images are downloaded from the Gallery.

**Tests / screenshots:** `tools/test-gallery.ts` (80 checks; uses `tools/exif-fixture.mjs` to build real EXIF+GPS JPEGs; ZIP verified with Python `zipfile`). `tools/shoot-gallery.mjs` draws abstract sample images (no real people), uploads them, and checks stored blobs + downloads have no Exif/GPS, ZIP validity, filters, viewer swipe/keys, compare, delete, persistence after reload, avatar in nav. Route `me/gallery` in `tools/postbuild.mjs`.

**Known limits**
- iPhone Safari (not installed to Home Screen) may clear site data after 7 days without a visit — UI tells users to add to Home Screen and download backups. Local-mode photos exist only on that device/browser.
- Downloads on iPhone go to Files (not Photos); saving straight to Photos would need the share sheet, deliberately left out (no sharing).
- ZIP is built in memory (store, no compression) — fine for dozens of photos, heavy for hundreds of originals on older phones.
- Local → account import moves photo metadata; the image blobs are keyed by photo id so they stay usable and upload after sign-in; the local-mode avatar is per namespace, so it has to be re-picked after signing in. Orphaned storage objects are possible if a delete fails and the device never comes back online.
- No server-side virus/image validation beyond the bucket's MIME/size limits; no face blurring; no cloud thumbnails (Supabase image transforms are a paid feature).

## Bio (Me) — built 16 Nov 2026

- Card on Me, directly under the profile header/avatar (`src/components/BioCard.tsx`, helpers in `src/lib/bio.ts`). Free-form text, 1,000 character cap.
- View: line breaks preserved (`pre-wrap`), emoji ok, "Read more" after 280 characters or 5 lines. Edit: textarea, live counter, Save / Cancel. Empty prompt: "Tell your story: goals, sports, why you train...".
- Rendered as React text (no `dangerouslySetInnerHTML`). `http://` / `https://` URLs are auto-linked (`rel="noopener noreferrer nofollow"`, `target="_blank"`). `javascript:` / `data:` and markup are not links; `<script>` and other HTML display as characters.
- Stored on the profile (`profile.bio`), so it persists locally, syncs with the profile JSON, is included in the JSON export, and is cleared by "Delete all data" (`store.wipe` → `clearedBio()`). Private — there is no public profile; the card says "Only you can see this."
- `supabase/schema.sql` (safe to re-run): `profiles.bio text` with a dropped-then-recreated `profiles_bio_len` check (`char_length(bio) <= 1000`). Documented in `SETUP.md` §2 and §10. Profile upsert writes the column; if an older database is missing it, the profile JSON still saves.
- Entitlement `profile.bio` is `free: true`.
- Tests: `tools/test-bio.ts` (length limit, trimming, plain-text escaping, safe / rejected links, collapse, persistence via normalize, export / delete helpers, schema + entitlements). Screenshots: `tools/shoot-bio.mjs` → `phone-me-bio.png`, `phone-me-bio-edit.png`, `phone-me-bio-empty.png`, `desktop-me-bio.png`.

## Ultra & Backyard (Train) — built 16 Nov 2026

- Routes: `/train/ultra` (tabs Plan · Weeks · Fuel · Prep · Research; landing when there's no plan), `/train/ultra/setup` (5-step quiz), and Timers modes `/timers?t=backyard[&yards=&lap=]` (backyard lap timer) and `/timers?t=ultra&w=&d=` (a plan session in the sequence timer, saved with `source = ultra:<week>:<weekday>` so the day shows as done). Entry cards: Train › Programs (`ultra-entry`) and the Expert level filter (`ultra-entry-expert`). Postbuild route copies were added for `train/ultra` and `train/ultra/setup`.
- Code: `src/lib/ultra.ts` (pure: screening, readiness, plan builder, fuelling, backyard maths/status, `unitText` for imperial), `src/data/ultraContent.ts` (research cards, checklists, crew, acclimation, race week/day, recovery, warning signs, USDA real foods, `ULTRA_SOURCE_IDS`), `src/pages/Ultra.tsx`, `src/pages/UltraSetup.tsx`, `src/components/BackyardTimer.tsx`. Styles are under `/* Ultra & Backyard */` in `styles.css`.
- Storage: `profile.ultra` (`UltraSaved`: quiz answers, createdAt, target, yards, level, applyToFuel, checks, fuel prefs). It syncs inside the profile JSON, so there's **no schema change**. The plan is rebuilt deterministically from the answers and createdAt (`planOf`). Backyard timer state is in localStorage `hybrd:t:byu` (timestamps, so it survives reloads and a locked screen).
- Safety: **stop** if under 18, chest pain/fainting/palpitations, pregnancy or a current injury (shows the safety block, and pauses any saved plan). **Doctor gate** (needs "my doctor cleared me") for a heart condition, kidney disease, insulin/sulfonylureas, a past heat stroke/hyponatremia/rhabdo/AKI, or an eating-disorder history. With ED history, calorie/macro numbers are hidden and never pushed to Fuel.
- Readiness: ready / stretch / bridge / too-soon, from prerequisite thresholds that are **HYBRD coaching guidelines** (labelled so in the UI). Bridge recommends a shorter race, fewer yards, or the 8–12-week Ultra Base Builder.
- Plan safety rules (all tested in `tools/test-ultra.ts` over 216 profiles):
  - weekly km ≤ 1.1× the last full week's *actual* km
  - long run ≤ 1.1× the longest of the previous 4 weeks (or of the reported last-30-day longest run)
  - cut-back every 3rd week (under 2 years of running or age 50+) or every 4th, at −30% of actual
  - phases base → build → specific → taper
  - taper of 2 weeks, or 3 for 100 mi and backyards of 20+ yards, averaging ~41–60% less (Bosquet 2007)
  - time-on-feet caps on long runs
  - easy days are consolidated so no easy run is under 5 km
- Backyard: 6.7056 km / 4.167 mi every hour (24 yards = 100 mi). The plan includes on-the-hour simulations, yard-pace "gears", night yards and a between-yards routine. The timer shows:
  - bell countdown, lap time, rest left, yards, distance, elapsed, average lap
  - 3/2/1-minute and bell cues (sound/voice/vibration)
  - a routine checklist, a missed-bell DNF state, and save-to-history (run, distance = yards × 6705.6 m, source `byu`)
- Fuel: race planner for carbs, fluid, sodium, kcal, protein and caffeine per hour, by gut training, weather, sweat test and salty-sweater flag.
  - Carbs: 30–50 g/h untrained, up to 60–90 g/h trained (never above 90). ISSN kcal is 150–300/h, or 200–400/h for long races.
  - Fluid is 450–750 mL/h, or capped at the measured sweat rate (≤ 1000 mL/h hot, ≤ 800 otherwise).
  - Sodium is 500–700 mg/L, at least 300–600 mg/h in the heat.
  - Caffeine is 1–2 mg/kg per dose with a 6 mg/kg/24 h cap.
  - Per-yard / per-aid schedule, 12 USDA real foods, sleep plan.
- Daily training nutrition: carbs 4–10 g/kg by the day's session, protein 1.6–1.8 g/kg, fat ~1 g/kg. The **"Use in Fuel"** toggle feeds `fuelTargets` (precedence: weight-loss → Coach → Ultra → profile). REDs warning card.
- Prep: gear lists filtered by race type, crew guide, heat/cold/altitude, your taper, race-week checklist (ticks saved to `profile.ultra.checks`), race-day plan, recovery and return to run (labelled as a HYBRD guideline), and warning signs with what to do (hyponatremia, heat illness, rhabdo/AKI, cardiac, hypothermia, altitude).
- Research: 18 summary cards plus a list of all 52 cited sources (44 new `ultra-*` entries in `sources.ts`). Citations were checked against PubMed/DOIs and the original pages.
- Entitlements `ultra.plan`, `ultra.backyardTimer`, `ultra.fueling`, `ultra.prep` and `ultra.research` are all `free: true`.
- Tests: `tools/test-ultra.ts` (81 checks). Screenshots: `tools/shoot-ultra.mjs` → `screenshots/phone-ultra-*.png`, `desktop-ultra*.png`. It fails on any console error.
- Known limits:
  - No push notifications for bells (the web app can't wake a locked phone reliably; cues play while the screen is on, and the screen is kept awake while the timer runs).
  - The backyard timer is a manual "Finished yard" tap (no GPS auto-lap).
  - Finish times and calories are estimates.
  - Plan text is written in metric and converted for imperial display by `unitText`.
  - Apple Health can't be read from the web app.

## Backyard distance units — built 16 Nov 2026

- A backyard **yard is one loop**, not a length unit: 4.167 mi / 6.706 km / 6,706 m / 22,000 ft (exact: 6,705.6 m and 22,000 ft; 24 yards = 100 mi = 160.9 km = 160,934 m = 528,000 ft).
- Backyard features (lap timer at `/timers?t=backyard`, setup when the race is a backyard, the Plan backyard card, Fuel per-yard schedule, and saved backyard history) have a **mi / km / m / ft** toggle. Yard (loop) counts are unchanged.
- The toggle defaults from the user's global mi/km setting (`profile.units`) and is persisted per user as `profile.byuDistUnit`. It does **not** change the global units setting used elsewhere.
- Loop distance, cumulative distance, a yards-to-distance table (thousands separators on m and ft), "A yard = one loop", and pace are all shown in the chosen unit. Pace is per mile for mi and ft, per kilometre for km and m; m/ft also show speed (m/s or ft/s) on the timer setup.
- Saved backyard workouts (`source: 'byu'`) store metres as before; history (Workout detail, Train history, Home recent) formats them in the chosen backyard unit (yard count is recovered from metres so 22,000 ft/yard stays exact). The timer now also saves per-yard laps.
- Code: `src/lib/ultra.ts` (`YARD_FT`, `fmtByuDist`, `fmtByuEquals`, `resolveByuUnit`, …), `src/components/ByuUnits.tsx`, timer / setup / plan / history views. Tests in `tools/test-ultra.ts`. Screenshots: `tools/shoot-backyard-units.mjs` → `phone-backyard-units-picker.png`, `phone-backyard-units-m.png`, `phone-backyard-units-ft.png`, `desktop-backyard-units.png`.


## Social: Friends & Stories — built 16 Nov 2026

**What it is:** a social layer at `/social`: public profiles, friends (requests, accept or decline, cancel, unfriend, block, invite links), a feed of posts (photos, text, workout card), 24-hour stories, likes and emoji reactions, comments, share and re-share, saves, notifications, reports and hiding. All 9 `social.*` features are `free: true` in `src/lib/entitlements.ts`. It needs Supabase accounts. In Local mode `SocialGate` shows "Connect accounts to use Friends & Stories" plus an opt-in **demo** with fictional sample people. Never present those as real users: every sample person has a `sample.` handle, a SAMPLE tag and a demo banner, and the sample images are SVGs labelled "SAMPLE ILLUSTRATION".

**Files**
- `src/lib/social.ts`: pure, unit-tested rules that mirror the SQL. It covers limits, the handle and display-name rules (reserved and `sample.*` names), the profanity filter (leet folding, word tokens, masking), age gates (`ageFromDob` and `ageGate`: under 13 blocked, under 18 forced to friends-only), the friend-graph reducer `applyAction`, `rateCheck`/`LIMITS`, `canSee`/`feedFor`/`visibleComments`/`canDeleteComment`, story expiry and grouping, notification text, URLs (`invite?u=`, `social/post?id=`, `social/profile?u=`; query params so GitHub Pages serves 200), `validatePost` and `checkSocialImage`.
- `src/lib/socialApi.ts` defines the `SocialBackend` interface, view types and `friendlyError`. `src/lib/socialDemo.ts` holds `seedDemo` and `DemoBackend` (idb-keyval `hybrd:social-demo:v1`; sample friends auto-react to your posts so alerts can be tried). `src/lib/socialSupabase.ts` holds `SupabaseSocial` (RPCs for the graph, the `social-media` bucket, signed URLs cached for 50 min, realtime on `notifications`). `src/lib/socialArt.ts` has the sample SVG art and initials avatars, and `src/lib/socialImage.ts` re-encodes images to ≤ 1440 px WebP/JPEG with metadata stripped (reusing the `gallery.tsx` helpers).
- `src/lib/socialStore.tsx`: `SocialProvider` (in `main.tsx`) and `useSocial()`. Its mode is `loading | underage | connect | signin | demo | live`. It also handles the badge (requests plus unread alerts), a 60 s poll, and a demo flag in localStorage `hybrd:social-demo`. Age comes from `profile.dob`, falling back to `profile.age`.
- `src/components/Social.tsx` holds the UI pieces: avatar, SampleTag, DemoBanner, SocialGate (it also resumes a pending invite), tabs, PostCard (with menu), ShareSheet, ReportSheet, StoriesRing/StoryViewer, RelButton and UserRow. `src/pages/Social.tsx` holds the pages: Feed, Create (post or story), Post and comments, Friends (friends/requests/find/blocked), Notifications, Saved, Profile, Setup, Rules and the Invite landing.
- Routes (lazy, in `App.tsx`; copies are made in `tools/postbuild.mjs`): `/social`, `/social/new`, `/social/post`, `/social/friends`, `/social/notifications`, `/social/saved`, `/social/profile`, `/social/setup`, `/social/rules` and `/invite`. Also: a Social item in the sidebar with a badge, a people icon in the phone top bar (on phones under 430 px the Coach pill becomes icon-only to make room), and Me › Friends & Stories. `Profile.dob` was added to `types.ts`.

**Supabase (`supabase/schema.sql`, Social section, safe to re-run; SETUP.md §11)**: 16 tables, all with RLS. The private DOB lives in `social_private`. Writes to the graph go only through `security definer` RPCs (`social_create_profile` checks age ≥ 13 and bans; then send, cancel, respond, unfriend, block and unblock, plus `social_my_blocks` and `social_handle_available`). BEFORE triggers force the author, timestamps, story expiry and friends-only for minors. AFTER triggers maintain counters and notifications. Rate limits go through `social_rate_check`. The `social_can_view*` helpers back the select policies. Policies are dropped in a loop and recreated, and there are column-level grants. The private bucket `social-media` (8 MB, jpeg/png/webp) has 4 policies, and reads follow post or story visibility. `notifications` is added to realtime when the publication exists. `social_cleanup_expired()` is for pg_cron. Reports keep a snapshot, and the moderation SQL is in SETUP.md §11.3.

**Tests and screenshots**
- `tools/test-social.ts`: 141 checks, including reactions (toggle, change, remove, top-3, like migration, blocked users).
- `bash tools/test-social-sql.sh`: applies the schema twice to real Postgres 17 using `tools/sql/supabase-local-shim.sql`, which provides local-only roles, `auth.uid()` and a storage stub. Then the Friends & Stories SQL checks in `tools/sql/test-social.sql` (122 policies after reactions were added). For `PG_BIN`, this box used the `@embedded-postgres/linux-x64` binaries in `/tmp/pgtest`.
- `tools/test-gallery.ts` now counts only the user-media storage policies.
- `tools/shoot-social.mjs`: 74 checks across phone, desktop and under-13 runs. It also fails on console errors and horizontal overflow. It writes `screenshots/phone-social-*.png`, `phone-friends.png`, `phone-friend-requests.png`, `desktop-social-feed.png` and `desktop-friends.png`, plus `phone-reactions-*.png` (comment bar, chosen reaction, reactor list, post bar).

**Emoji reactions (19 Nov 2026):** press-and-hold (~400 ms, touch and mouse) on a comment bubble or the React / Like button opens a floating pill with seven system emoji — Like 👍, Love ❤️, Haha 😆, Wow 😮, Sad 😢, Angry 😠, Dislike 👎 — no Care/hug, and not Facebook's artwork. Short tap on React/Like toggles Like; picking the same reaction again removes it; one reaction per user per post or comment. A coloured label sits next to Reply, with the top reaction icons and a count; tapping the count opens a sheet of who reacted, with tabs by type. The same bar is on post likes. Old likes migrate to the Like reaction (`migrateLikesToReactions`, and `likes` rows sync with `kind = 'like'` in SQL). Keyboard: context-menu key or Shift+F10, arrow keys, Enter, Escape. iOS callout and text selection are suppressed on the bubble without breaking scrolling. Haptics fire where `navigator.vibrate` exists; the scale-in animation respects reduced motion.

Pure helpers live in `src/lib/social.ts`. The UI is `src/components/Reactions.tsx`, wired into `PostCard` and the comments list. `SocialBackend.setReaction` / `listReactions` (demo + Supabase); `setLike` is a Like-shaped wrapper. Table `public.reactions` (check on the 7 kinds, unique `(user_id, target_type, target_id)`, owner-only write RLS, visibility inherited from the post/comment, `like_count` = total post reactions). Schema is safe to re-run and migrates existing `likes`. Demo seed includes mixed reactions on posts and comments. Notifications stay type `like`, with an optional `reaction` column and wording for comments / non-Like types.

**Known limits**
- The live Supabase client (`socialSupabase.ts`) is typechecked, and its SQL is verified on Postgres, but it hasn't been run end to end against a hosted Supabase project yet. Test it with two accounts (SETUP.md §11.4) before launch.
- The profanity filter is client-side and English-centric. There's no automated image moderation, so moderation means reports plus manual SQL.
- Expired stories vanish from the app at 24 h, but rows stay until `social_cleanup_expired` runs, and their image files stay until deleted in Storage.
- There are no push notifications (alerts arrive in-app via realtime or a 60 s poll). There are no DMs and no video.
- Live-mode "suggested" people are recent public profiles, not friends-of-friends.
- Demo data stays on the device (Reset/Exit in the banner). A user who enters an under-13 DOB is locked out of Social on that device (by design). Everything else in HYBRD still works.

## Gallery videos (Me › Gallery) — built 16 Nov 2026

**What it is:** the private Gallery at `/me/gallery` now takes videos as well as photos: upload one or many (MP4, MOV/QuickTime, WebM) or record one on a phone (`accept="video/*" capture="environment"`), tag / caption / date them like photos, play them in the full-screen viewer, and download them at original quality. Entitlement `gallery.videos` is `free: true`.

**Files**
- `src/lib/mp4.ts` (new, pure, unit-tested): ISO BMFF box walking (32/64-bit sizes, size 0 = to end), `sniffContainer` (ftyp brand `qt  ` = MOV, EBML = WebM), `parseMoov` (duration from `mvhd`, display size + rotation from the video `tkhd` matrix, recording date from `mvhd` creation time, GPS telemetry track types), `stripLocationInBox` / `stripVideoLocation` / `hasVideoLocation`.
- `src/lib/media.ts`: `GalleryItem` gains `kind` ('video'; missing = photo), `duration`, `container`, `localOnly` + `cloudNote`, `telemetry`, `playable`. New `detectKind`, `videoMime`, `checkVideo`, `checkDuration`, `checkMedia`, `fmtDuration`, `typeCounts`, `quotaState`, `isBackedUp`, `cloudPlan`, `zipPlan`, `zipLayout` + `crc32Update`; `filterItems` / `tagCounts` take a type filter; `usage` counts videos; `extFor` knows mp4/mov/webm.
- `src/lib/gallery.tsx`: `cleanVideo` (location strip on Blob slices), `probeVideo` (hidden `<video>`: duration incl. the MediaRecorder-WebM "seek to the end" trick, size, poster frame), `prepareVideo`; ZIP is now assembled from Blob parts (each original hashed in 8 MB slices, never copied into one array); sync handles device-only videos.
- `src/pages/Gallery.tsx`: type filter (All / Photos / Videos, `?type=photo|video`, combines with `?tag=`), video tiles (play mark + duration badge), viewer video player, upload sheet video rows + quota warnings, "Too big for one .zip" sheet, Record button.

**Behaviour**
- Caps: 200 MB and 5:00 per video (`VIDEO_CAP`, `VIDEO_MAX_SECONDS`), 10 videos + 30 photos per batch. Unknown duration (codec the browser can't read) is allowed. AVI / MKV / 3GP refused with a friendly message.
- Original bytes are kept — **no client-side re-encode**. For videos `orig` = the video file, `disp` = 1600 px poster (WebP/JPEG), `thumb` = 480 px poster; same IndexedDB keys as photos (`g:<id>:orig|disp|thumb`).
- Poster + duration + size come from the browser; if it can't decode the codec (e.g. iPhone HEVC in Chrome on some systems) the file is still saved with a drawn placeholder poster, `playable: false`, and duration/size from the `moov` box. The viewer then explains and offers the download.
- Date: `mvhd` recording time → file modified date → today (editable). Labelled "date from video".
- Viewer: inline `<video controls playsInline autoPlay>` with the poster, **muted by default** (top-bar mute button, `M` key), loop toggle (`L` key), `Space` play/pause, ← → / swipe between photos and videos (drags on the bottom 64 px control bar are not swipes), Esc closes.
- Downloads: a single video downloads as its original file (`hybrd-<date>-<tag>-<id>.mp4|mov|webm`). Several files → one store-only ZIP while the originals total ≤ 500 MB (`ZIP_MAX`); above that a sheet lists each file for one-by-one download (+ "Photos only as .zip").
- Storage: the Gallery card shows photos / videos / MB, a browser-storage bar from `navigator.storage.estimate()` and a warning at ≥ 80 %. The upload sheet blocks saving when the batch won't fit (5 % reserve) and warns when it will push usage over 80 %. A `QuotaExceededError` while saving shows a clear message.
- Compare stays photos-only (button disabled unless exactly two photos are selected). The Social story picker only lists photos.

**Privacy of video metadata**
- Phones hide the recording location inside MP4/MOV files. Because videos are not re-encoded, HYBRD strips it at byte level before saving or uploading: QuickTime/Android `udta/©xyz`, 3GPP `udta/loci`, iTunes-style `ilst/©xyz`, Apple `meta/keys` + `ilst` entries named `com.apple.quicktime.location.*` (value zeroed, key renamed) and XMP packets that mention GPS. Each blanked box is renamed `free` and zeroed **in place without changing any size**, so `stco/co64` sample offsets stay valid and the audio/video data is byte-for-byte identical. Only the small metadata boxes are read into memory (`moov` is a few MB even for 5 min); the rest of the file is spliced back as Blob slices.
- Not removable without a remux: GPS **telemetry tracks** (GoPro `gpmd`, Android `camm`). They are detected and the user is warned (upload sheet + viewer). If a file's box structure can't be fully read, the user is told it may still contain location data. WebM has no standard location field.
- Other metadata (camera make, creation time) is kept.

**Supabase**
- `gallery_items` gets generated, read-only columns `media_type`, `duration_s`, `poster_path`, `local_only` (from the row JSON; safe to re-run) + index on `(user_id, media_type)`.
- `user-media` bucket: 50 MB per file (the Free plan's global maximum) and `video/mp4`, `video/quicktime`, `video/webm` allowed. `CLOUD_FILE_CAP` in `media.ts` must match the bucket limit. Pro can raise the global limit (up to 500 GB per file) — raise the bucket limit and `CLOUD_FILE_CAP` together (SETUP.md §10.1).
- Videos over the cap stay on the device (`localOnly`, "Device only" pill in the viewer when signed in); their poster + thumbnail still upload so other devices show the tile. If the bucket refuses a video (413/415 or a size/MIME message — e.g. schema not re-run), the item is marked device-only with `cloudNote: 'refused'` instead of blocking the sync queue.

**Tests and screenshots**
- `tools/test-gallery.ts`: 169 checks without the old photo fixture (171 with it). New video checks cover type detection, sniffing, caps, `fmtDuration`, synthetic MOV boxes (duration, rotation, date, every location record, length unchanged, mdat untouched, idempotent, GoPro telemetry detection), real ffmpeg files (Android-style MP4 `loci`, QuickTime `©xyz`, iPhone keys, faststart MP4) checked with `ffprobe` before and after, decode check and identical video frame MD5s, filters / counts / usage, quota states, cloud plan, ZIP size guard and the streamed ZIP layout checked with Python `zipfile`, and schema / SETUP / Social wiring.
- `tools/sql/test-gallery-video.sql` (run by `tools/test-social-sql.sh`): generated columns on real Postgres, read-only, bucket limits.
- `tools/shoot-gallery-videos.mjs`: 103 checks across phone and desktop. Sample videos are generated with ffmpeg (motion graphics, no people), one iPhone-style MOV with a real location tag. Checks: refusals (6:10 video, AVI), drafts, location removed in IndexedDB and in the download (ffprobe), same size, frames identical, filters, autoplay muted, loop, `M` key, keyboard + swipe nav, ZIP of video + photo, compare rules, Me preview, reload persistence, delete, no console errors, no horizontal overflow. Writes `screenshots/phone-gallery-videos.png`, `phone-gallery-video-player.png`, `phone-gallery-video-upload.png`, `desktop-gallery-videos.png`.

**Known limits**
- No trimming: a trim without re-encoding needs an MP4 remux (keyframe-accurate cuts, edit lists), which isn't robust enough in the browser. Users trim in their phone's Photos app first (the error messages say so).
- Playback depends on the browser's codecs: HEVC/H.265 (iPhone "High Efficiency") plays in Safari but not in every Chrome / Firefox. Those files are kept and downloadable.
- GPS telemetry tracks (GoPro / some Android) are detected but not removed.
- Large videos fill browser storage fast; iOS Safari may evict site data after 7 days without a visit unless HYBRD is on the Home Screen. Uploads use the standard Supabase upload (not resumable TUS); a failed upload retries on the next sync.
- Supabase upload of videos hasn't been run end to end against a hosted project yet (no keys in `config.js`).

---

## Sleep nutrition (Fuel › Sleep, `/fuel/sleep`) — built 16 Nov 2026

- Files: `src/lib/sleep.ts` (pure, Node-testable: safety `screen`, `suppStatus`/`suppSuggestions`, caffeine model `halfLife`/`caffeineAt`/`cutoffHours`/`latestFor`/`band`, `buildPlan` timeline, `pickDinner`/`pickSnack`/`pickDrink`, log `stats`/streaks/`trend`/`compareFlag`, `DRINKS`). `src/data/sleepContent.ts` (31 graded evidence items + tips, `SLEEP_SOURCE_IDS`). `src/data/sleep-recipes.json`, built by `tools/build_sleep_recipes.py` from USDA SR Legacy (`public/data/foods-usda.json`): 19 recipes (4 dinners, 8 bedtime snacks, 7 drinks), ids `sleep-*`, `cat: 'sleep'`, plus `kind`, `timing`, `grade` and `sugar`. They're in `ALL_RECIPES`, so `/fuel/recipe/:id` works (the back link goes to the Sleep foods tab) and Fuel › Meals & drinks has a "Sleep & evening" filter. Pages: `src/pages/Sleep.tsx` (`?tab=plan|caffeine|log|foods|evidence`) and `src/pages/SleepSetup.tsx` (Health → Your night → Caffeine → Goal → Your plan). The entry card is `src/components/SleepCard.tsx` on Fuel, and Fuel's "Sleep" tab goes to the route. CSS is under `/* Fuel › Sleep */` (`sl-*`); the `sl-root` wrapper stops long source chips from overflowing on phones. A `moon` icon was added.
- Sources: 68 new `sleep-*` entries in `src/data/sources.ts` (PubMed-verified citations with DOIs, NIH/NCCIH/ODS, FDA, EFSA, USDA, AASM, ACP, ACG, IOC). The Evidence tab lists 73 (it reuses `issn-protein`, `issn-timing`, `acsm-fluid`, `acsm2016` and `ultra-caffeine`). Every timeline item, note, evidence card, drink and recipe cites at least one id, and tests check that each id exists.
- Grades: **strong** for caffeine harming sleep (Gardiner 2023 meta, EFSA), alcohol cutting REM (Gardiner 2025 meta) and CBT-I as first-line (AASM, ACP). **Moderate** for late meals and reflux (Fujiwara, ACG 2–3 h), nicotine, evening exercise (fine unless vigorous and ending ≤ 1 h before bed; Stutz), pre-sleep casein 30–40 g (ISSN, Res, Snijders), melatonin for jet lag across 5+ time zones (Cochrane) and decaf swaps. **Limited** for tart cherry, kiwifruit, milk, tryptophan, high-GI carbs ~4 h before bed, fatty fish, Mediterranean diet, magnesium, glycine, L-theanine, ashwagandha, chamomile, late fluids and race/shift guidance. **Weak** for valerian and spicy food (6 people).
- Caffeine model, labelled an estimate everywhere: first-order decay, instant absorption. Half-life is 5 h (IOM mean, range 1.5–9.5). "Barely affects me" uses 3 h and "very sensitive" 7 h. Smoking ×0.6, oral contraceptives ×2 (IOM "can double"), pregnancy ×2 (a modelling assumption), clamped to 1.5–15 h. The bedtime "line" `SAFE_MG` = 107·0.5^(8.8/5) ≈ 31.6 mg, i.e. what one coffee leaves at Gardiner's 8.8 h cutoff, so `cutoffHours(107)` = 8.8 h exactly. A pre-workout (217.5 mg) gets 13.9 h, slightly stricter than the study's 13.2 h. Colour bands: ≤ 31.6 low, < 100 some, ≥ 100 high (EFSA: 100 mg near bedtime may affect sleep). `latestFor` gives the latest time for another drink counting what's already logged. Drink mg values: USDA (coffee 95, espresso 64/127, black tea 47, green 28, cola 33, energy 75, dark chocolate 22, decaf 2); the pre-workout serve is from Gardiner.
- Plan logic (`buildPlan`, all in minutes before bed, so midnight-crossing and day-sleep shift schedules work):
  - Caffeine cutoff from the usual drink. If the cutoff is longer than the waking day, the plan says "skip it today".
  - Last big meal 3 h before bed (4 h for the onset goal, per Afaghi, and for GERD).
  - If training ends after that, a main meal comes 2–3 h before the session and a recovery meal ~45 min after it. Under 90 min before bed that becomes a recovery shake, which counts as the snack and the drink.
  - A vigorous session ending < 60 min before bed gets a warning. A caffeinated pre-workout gets flagged when it would leave more than the line at bed.
  - Alcohol item: "skip it" for race/recovery nights, otherwise "one, with dinner".
  - Rehydrate after training (ACSM). Taper fluids 2 h before bed (3 h if waking to pee). The taper is labelled a "HYBRD default" because it isn't a tested rule; with kidney disease it defers to the clinician.
  - Evening drink by goal: chamomile for onset (not with blood thinners, sedatives, pregnancy or breastfeeding), tart cherry for deeper sleep, warm milk or soy otherwise, herbal for shift work. It's skipped when the bedtime protein is a shake.
  - Bedtime snack by goal and diet. GERD: snack ≥ 90 min before bed.
  - Under 7 h in bed gets a warning.
  - Notes for race night/jet lag, shift work (Lowden), nicotine, pregnancy caffeine (200 mg), teens and drug-tested athletes (IOC).
- Safety screen:
  - Under 18 → `minor`: food and drink only, no supplements, teen caffeine/energy-drink notes.
  - Any of these → `caution`, and the user must tick "I'll talk to my doctor": pregnancy, breastfeeding, sedatives, antidepressants, blood thinners, BP meds, other prescription meds, sleep disorder, insomnia > 3 months, kidney, GERD, liver, epilepsy, thyroid/autoimmune.
  - Per supplement (`suppStatus`): ok / doctor / avoid. Avoid when: under 18 (all), ashwagandha in pregnancy, breastfeeding, liver or thyroid, valerian with sedatives or liver, magnesium with kidney disease. Doctor otherwise whenever any flag is set; melatonin with blood thinners or epilepsy is doctor.
  - Suggestions appear only if the person opts in and the status is ok. Melatonin is suggested only for race + 5 time zones. Valerian and ashwagandha are never suggested.
  - The CBT-I / not-medical-advice banner is on every tab and in setup.
- Storage: collection `sleeps` → table `sleep_logs` (one row per night, id `night-YYYY-MM-DD`, `date` = morning woke) and `caffeine` → `caffeine_logs` (one row per drink). Both are in `COLLECTIONS`, `emptyData`, `TABLES` and `schema.sql`: inserted before `fasting_logs` in both table loops, plus RLS enable, anon revoke, authenticated grant and the check list. The plan lives on the profile (`profile.sleep`: quiz, level, ack), so it syncs in `profiles.data`. "Late caffeine" is pre-ticked in the morning log when logged caffeine left more than the line at bedtime. Sample data adds 13 nights (tagged `sample-sleep-*`, removed with the other sample data).
- Log stats: 7-night average hours and quality, nights ≥ 7 h, logging streak, 7 h+ streak and best, a 14-night trend (bars with a 7 h line, quality numbers). "Your patterns" compares nights with and without late caffeine, alcohol or a late meal, shown only with ≥ 3 nights on each side, and labelled "a pattern, not proof".
- Entitlements: `sleep.plan`, `sleep.caffeine`, `sleep.log`, `sleep.recipes`, `sleep.research`, all `free: true`. Routes `fuel/sleep` and `fuel/sleep/setup` were added to `tools/postbuild.mjs` and `App.tsx` (lazy).
- Tests: `tools/test-sleep.ts` (123 checks: model and the 8.8 h anchor, decay, latestFor, plan timing incl. midnight/shift/GERD/late training, safety and supplement gates, stats/streaks/trend/compare, content and source integrity, recipe macros, storage/schema/route wiring). `tools/sql/test-sleep.sql` (owner-only RLS, anon denied) runs from `tools/test-social-sql.sh`. Screenshots: `tools/shoot-sleep.mjs` (phone + desktop, includes a no-horizontal-overflow check) → `screenshots/phone-sleep-*`, `desktop-sleep-*`.
- Known limits:
  - The caffeine curve is a population model, not a measurement (genetics, liver disease, medicines and absorption time aren't modelled beyond the sensitivity choice).
  - The pre-workout default (218 mg) must be replaced by the label value through the custom amount.
  - No reminders/notifications for the cutoff (Web Push is installed-PWA only on iOS).
  - No wearable sleep import.
  - Most food evidence is small or short trials, and that's how it's graded.
  - Recipe macros are USDA estimates.
  - Supabase sync of the two new tables is covered by the local SQL test, but hasn't been run against the hosted project.

## Mind & Recovery (`/mind`) — built 17 Nov 2026

- **Where it lives:** a new top-level route `/mind` (“Mind” in the desktop side nav, between Fuel and Burn; the phone bottom nav stays at 5 items). Entry points: a Home card (`src/components/MindCard.tsx`: readiness chip or “Check in · 20 s”, Breathe 5 min, Get help), two Me rows (Mind & Recovery, Get help now), and a readiness line on Coach › Today (`ReadinessChip`). Routes: `/mind?tab=today|breathe|skills|recover|journal|trends|evidence`, `/mind/setup`, `/mind/help`, `/mind/breathe/:id` (`sigh|box|resonance|prerace`, `?min=`), `/mind/routine/:id` (`post-run|upper|hips-ankles|foam|downshift`), `/mind/program/:id?day=N` (`discipline|prerace|stress|focus`). `mind`, `mind/setup` and `mind/help` are in `tools/postbuild.mjs`; the dynamic ones use the 404 fallback.
- **Files:** `src/lib/mind.ts` (pure, Node-testable logic: crisis constants + `crisisInText`, setup screen + `toolStatus`, HYBRD Pulse (`PULSE_ITEMS`, `pulseScore`, `pulseBand`, `pulseTrend`, `PULSE_DISCLAIMER`) + optional PHQ-4 scoring + `screenOutcome`, `readiness`, `baselines`, `sleepPenalty`, session-RPE load (`loadSummary`, `isHard`, `hardYesterday`), `recoveryPlan`, `coldHeatAdvice`, `deloadSignal`, breathing `PATTERNS` + pacer maths (`sessionTimeline`, `phaseAt`, `scaleAt`), streaks / `trend` / `patterns` / `moodWatch` / `programProgress`). `src/data/mindContent.ts` (41 graded evidence cards, 4 programs with 24 written lessons, 5 timed routines, tips, `MIND_SOURCE_IDS`). Pages: `Mind.tsx`, `MindSetup.tsx`, `MindHelp.tsx`, `MindPlayer.tsx` (breathing + routines), `MindProgram.tsx`. Shared UI: `src/components/MindBits.tsx` (CrisisCard, NotTherapy, MGrade, Ring). CSS under `/* Mind & Recovery */` (`mn-*`, reusing `sl-*` grade/trend/grid classes); `mn-root` guards against sideways overflow. New `mind` icon.
- **Storage / sync:** collections `checkins` → `mind_checkins`, `journal` → `journal_entries`, `mindsessions` → `mind_sessions`, `screens` → `mind_screens` (types.ts, `emptyData`, `TABLES`, `schema.sql` in all four places, inserted *before* `sleep_logs` so the sleep/gallery test contracts hold). `profile.mind` (setup answers) syncs with the profile. **Privacy:** if the user picks “keep my journal and check-ups on this device only”, new journal entries and check-ups get `localOnly: true`; `store.tsx` (`isLocalOnlyRec`) never uploads them or queues them on pull, and the database rejects them anyway (`journal_entries_not_local_only`, `mind_screens_not_local_only` check constraints). Daily check-ins and sessions always sync so readiness works across devices. Known limit: turning privacy on later does not delete copies that already synced (delete them in the app — deletes sync as `deleted: true`).
- **Safety layer (every Mind screen):** a compact crisis strip (call/text 988, 911, “contact your local emergency services”, findahelpline.com) plus “HYBRD Mind is self-care and training support, not therapy, diagnosis or medical advice”. `/mind/help` has big Call 988 / Text 988 / 911 buttons (`tel:` / `sms:` links work offline), NIMH warning signs, how to help a friend, when to see a professional, and the physical red flags. Crisis language in a journal entry, program note or check-in note (`crisisInText`, which ignores training slang like “suicide sprints/drills/runs”) shows the full crisis card — it never blocks saving and never claims to assess risk. Answering “yes” to the direct safety question in the check-up → crisis outcome with 988/911 first. Low mood on 3 days running → gentle note; low mood on ≥ 10 of the last 14 days (≥ 7 logged) → “worth talking to a professional” (NIMH’s 2-week guidance). Under 18: “talk to a parent, guardian, school counselor or doctor” wording everywhere, an extra crisis card in setup, no cold-water immersion, sleep need 8 h. Health toggles adapt tools: breath-holds removed (5 in · 5 out) for pregnancy, heart, lung, epilepsy or panic; cold water “ask your doctor” with heart/pregnancy, “skip” with Raynaud’s; sauna “ask your doctor” with heart/pregnancy. Red flags (chest pain, one-sided numbness, dark urine with severe muscle pain, head knock, pop/swelling, bony-spot pain, fever) force “Stop — get checked”, three with “call 911”.
- **Readiness (labelled “Heuristic”, formula v1):** wellness = sleep quality 20% + soreness 20% + energy 20% + stress 15% + mood 15% + motivation 10% (1–5 each; stress/soreness inverted; Hooper/McLean domains) → 0–100. Adjustments: sleep < 7 h −5, < 6 h −10, < 5 h −15 (teens 8 h); HRV (rMSSD) > 1 SD below the 7-day ln-mean (needs ≥ 5 readings) −10; resting HR ≥ 5 bpm above the 7-day mean −5; hard session yesterday −5. Bands: ≥ 70 train as planned, 50–69 go easier, < 50 recovery day. Overrides: red flag or sharp pain → stop; ill → recover; niggle caps at go easier. Sleep hours pre-fill from today’s Fuel › Sleep log entry. The card shows every factor and the points it cost. HYBRD defaults (weights, −5/−10 values, 70/50 bands) are practice-based choices, not validated cut-offs — the underlying wellness questions and session-RPE are what the evidence supports.
- **Training load:** session RPE × minutes (Foster). Sessions without RPE use a typical RPE per type and are counted as “estimated”. Acute = last 7 days, chronic = weekly average of the 21 days before (uncoupled), ratio shown only with ≥ 28 days of history and **graded weak / “not an injury predictor”** (Impellizzeri, Lolli). Monotony and strain shown. “Hard” = RPE ≥ 7, ≥ 90 min, or ≥ 1.5 × your typical session.
- **Recovery toolkit:** planner after the latest hard session in 48 h (refuel ~0.3 g/kg protein, rehydrate, cold-water advice by goal and session type, mobility link, Sleep link, alcohol, next-day guidance, back-to-back warning), a “racing within 24 h” toggle, cold & heat guide with safety rules, deload signal (≥ 4 weeks since a week < 70% of average **and** a second signal) + how-to, 14-day load bars, DOMS vs injury. 5 routines with a move timer (sides doubled, 5 s transitions, prev/next/pause, wake lock).
- **Breathing player:** cyclic sighing (5 min, moderate), box (limited), resonance 5/6/7 per min (moderate), pre-race calm (4 min: sigh → resonance with imagery cue → “switch on”; limited). Animated orb; `prefers-reduced-motion` swaps it for a progress bar and text. Optional soft tone (Web Audio) and vibration (`navigator.vibrate`, where supported — not on iOS Safari). Sessions ≥ 1 min are logged to `mind_sessions`.
- **Programs (all original text):** 7-Day Discipline Reset, Pre-Race Confidence (7 days, incl. PETTLEP imagery scripts), Stress Reset (5), Focus (5). Each day: lesson, steps, optional tool (breathing / imagery / routine), journal prompt; completion = a `program` session `id:day`.
- **Journal:** win / gratitude / reflect / free with rotating prompts, 4,000-character cap, edit/delete, device-only badge. **Trends:** 14/30-day readiness bars, mood/stress strip, streaks (check-in streak, best, days logged, averages, minutes), “your patterns” (sleep 7 h+, day after a hard session, high stress) only with ≥ 3 days on each side, labelled “a pattern, not proof”. **HYBRD Pulse (replaced the WHO-5 check-up on 26 Nov 2026):** weekly, six original questions + direct safety question, optional PHQ-2/GAD-2 add-on (off by default), 0–100 score with HYBRD bands, breakdown, focus tips, trend; gentle 988 line on a low week; general-wellness disclaimer on every result. See “HYBRD Pulse” below.
- **Evidence:** 41 cards. Strong (10): if–then plans, progress monitoring, external focus, exercise for mood, sleep, stretching doesn’t reduce soreness, wellness self-report, session RPE, PHQ-2/GAD-2, athlete mental health (the WHO-5 card was replaced by a `pulse` card graded Limited — HYBRD’s own, unvalidated tool). Moderate (19): breathwork, cyclic sighing, resonance, mindfulness, self-talk, imagery, goal setting, habits, routines, burnout, CWI soreness, CWI blunting strength gains, massage, compression, DOMS vs injury, overreaching vs OTS, alcohol, life stress & injury, asking about suicide. Limited (11): HYBRD Pulse, box breathing, reappraisal, gratitude, expressive writing, self-compassion, sauna, foam rolling, cool-down, deload, HRV-guided training. Weak (1): ACWR. Sources: 120 new `mind-*` entries in `src/data/sources.ts` (DOIs verified via Crossref; abstracts read via Europe PMC; NIMH, SAMHSA 988, WHO, NCCIH, APA, AAOS, MedlinePlus, NHLBI pages). The Evidence tab lists 130 (it reuses `foster`, `sleep-walsh`, `sleep-watson`, `sleep-gardiner-alcohol`, `ultra-racinais`, `ultra-riebe`, `issn-protein`, `issn-timing`, `acsm-fluid`, `wl-reds`). 988lifeline.org, heart.org and cdc.gov block automated checks, so the SAMHSA 988 and NHLBI pages are cited instead.
- **Licensing (updated 26 Nov 2026):** **WHO-5 has been removed** (it is CC BY-NC-SA 3.0 IGO — non-commercial only, so it blocked premium). Its replacement, **HYBRD Pulse**, is fully original: HYBRD wrote the questions, the 0–4 emoji scale, the scoring (sum ÷ 24 × 100) and the bands; a unit test fails if any WHO-5 item wording or response label reappears. PHQ-2 / GAD-2 remain as an **optional, off-by-default** add-on — free to reproduce (“No permission required to reproduce, translate, display or distribute”, Pfizer attribution shown). No other licensed instruments are used; the daily check-in uses generic wellness wording. Nothing in Mind needs a licence before premium.
- **HYBRD Pulse — design rules (keep them):** general-wellness only (FDA General Wellness guidance, Jan 2026): never name a disease or condition in Pulse copy, never show clinical cut-offs, never call a result abnormal, never claim it is validated, clinical, a screening test or a diagnosis. Low weeks only suggest being kind to yourself and, if it lasts, talking to someone (a parent/guardian/school counselor for under-18s) plus a gentle 988 line. The direct safety question still routes “yes” to the full crisis card. Files: `src/lib/mind.ts` (Pulse section), `src/components/Pulse.tsx`, `src/pulse.css` (theme variables only, so light/dark both work), `src/pages/Mind.tsx`. Storage: same `screens` collection / `mind_screens` table with `v: 2, pulse: number[6]`; legacy `who5` rows are kept untouched, labelled “older format (retired)” and never scored. Screenshots: `tools/shoot-checkin.mjs` → `screenshots/phone-checkin-*.png`, `desktop-checkin-result.png`.
- **Before premium (not legal advice):** the optional PHQ-2/GAD-2 add-on uses published depression/anxiety cut-offs, which is the one part of Mind that goes beyond general-wellness wording — have a lawyer confirm it, or drop it. Also have a lawyer check the privacy policy/consent flow against Washington’s My Health My Data Act (and Nevada/Connecticut), the FTC Health Breach Notification Rule and COPPA once accounts and sync are live.
- Entitlements: `mind.checkin`, `mind.breathe`, `mind.programs`, `mind.recovery`, `mind.journal`, `mind.trends`, `mind.screening`, `mind.research`, all `free: true`. Sample data adds 18 check-ins (today left open), 4 journal entries, 10 sessions (Discipline days 1–3) and one check-up, all removable with the rest of the sample data.
- Tests: `tools/test-mind.ts` (191 checks: readiness maths and overrides, baselines, crisis words incl. slang exclusions, crisis/professional messaging + under-18 wording, red flags, tool gating, HYBRD Pulse scoring/bands/support/legacy records + no-WHO-5-wording guard, optional PHQ-4 cut-offs, load/ratio/monotony/hard sessions, planner, cold/heat, deload, pacer timing + orb, streaks/trends/patterns/mood watch, programs, content + source integrity, storage/sync/schema/route/entitlement wiring, safety UI presence). `tools/sql/test-mind.sql` (owner-only RLS, anon denied, device-only rows rejected) runs from `tools/test-social-sql.sh`. Screenshots: `tools/shoot-mind.mjs` (phone + desktop, no-horizontal-overflow check on every shot, reduced-motion check) → `screenshots/phone-mind-*`, `desktop-mind-*`.
- Known limits:
  - Readiness is a transparent heuristic, not a validated score; it can’t see illness, under-eating (RED-S) or life events you don’t log.
  - HRV / resting HR are typed in — no wearable import yet (native app later: HealthKit / Health Connect).
  - Crisis-word detection is a simple English phrase list: it will miss some messages and is not a risk assessment. No human monitors entries, and HYBRD can’t contact anyone. Non-English text isn’t checked.
  - 988 is US-only; other countries get “contact local emergency services” + findahelpline.com, not a per-country number.
  - Vibration doesn’t work on iPhone Safari; audio cues need a tap first (browser autoplay rules). No background audio when the screen locks.
  - Turning on “device only” later doesn’t remove entries that already synced.
  - HYBRD Pulse is not validated; it is labelled as a reflection tool everywhere (see above).
  - Supabase sync of the four new tables is covered by the local SQL test, but hasn’t been run against the hosted project.


## Messages (private DMs + group chats, `/messages`) — built 19 Nov 2026

**What it is:** Instagram/Messenger-style private messages. People can message each other even if they aren't friends: non-friends land in **Requests**. It covers 1:1 chats and groups (up to 32 people), text and emoji, photos and videos, workout cards, replies, the same 7 press-and-hold reactions as posts (👍 ❤️ 😆 😮 😢 😠 👎), editing within 15 minutes ("Edited"), unsend for everyone, delete for me, copy and forward. It also has sent / delivered / seen, typing indicators, date separators, unread counts and a badge, mute, pin (max 3), archive, search, and an offline outbox with retry. All 7 `messages.*` features are `free: true`.

**PRIVACY (say it exactly like this, never "encrypted"):** messages are stored in Supabase and protected by Row Level Security. Only people in a chat can read it, and the HYBRD team can read reported messages. They are **NOT end-to-end encrypted.** The UI says so in the inbox footer, chat details and Messages › Privacy. Email addresses and phone numbers are never shown. Profiles only carry a handle, display name and avatar.

**Rules (enforced by the database; `src/lib/messages.ts` mirrors them for the demo and instant UI feedback)**
- **Who can message me** (`dm_settings.who_can_message`): Everyone (default for adults) / Friends of friends / Friends only (default for under-18s) / No one. "No one" stops new chats; existing chats keep working.
- **Requests:** a non-friend's first message creates a request. The sender can send **3 messages** until it's accepted (`dm_request_limit`). They see only "Sent", never Delivered/Seen, until acceptance. Decline is silent: the sender still sees a pending request. Becoming friends turns a pending request into a normal chat (`friendships_dm_after` trigger). Request previews, notifications and media are hidden or blurred until you tap. Requests can be Accepted, Deleted, Blocked or Reported.
- **Under 18 (13–17):** minors and adults can only chat while they're friends, in both directions and for existing chats too. If they unfriend, the chat stops (`dm_minor_block`, checked on every message). A teen can join a group only if they're friends with every adult in it. The 13+ gate is the existing `SocialGate`.
- **Blocks** reuse `blocks` from Friends & Stories. A block stops sending, reacting, presence and new chats both ways, and the error is a generic "You can't message this account".
- **Groups:** you can add friends only. Admins rename the group, remove people and make admins. Anyone can leave, and if the last admin leaves the next member is promoted. People added later don't see earlier history (`cleared_at` = join time).
- **Edit/unsend:** only the sender. Edits are allowed for 15 minutes on text and captions. Unsend wipes the text, media and reactions and leaves a placeholder. "Delete for me" is per person (`message_hidden`), and "Delete chat" hides history for me only (`cleared_at`).
- **Read receipts and activity status are reciprocal:** turn yours off and you don't see others'.
- **Safety:** the profanity filter masks words (`cleanText`). Rate limits are 30 messages a minute, 400 an hour, 20 new chats an hour, 30 requests a day, 20 groups a day, 300 reactions an hour and 30 reports a day. Links are http(s) only, never auto-fetched or previewed. Risky links (shorteners, raw IPs, punycode, http, fake "hybrd") get a ⚠️, and links from non-friends open through a "Leaving HYBRD" sheet. Scam wording or links from strangers show a "Be careful" banner, and sharing a phone or email with a stranger shows a caution. Crisis words in the composer show the Mind 988 card (`crisisInText` + `CrisisCard`). It **never blocks sending**.
- **Reports** (`message_reports`): the reasons are the same as Friends & Stories. A trigger snapshots the reported message, or the last 20 messages for a conversation report, plus the reported user. Reporters can't read reports, and moderators use the SQL editor (SETUP.md §12).

**Files**
- `src/lib/messages.ts`: pure rules (eligibility, requests, groups, edit/unsend, reactions, unread/folders/badge, status, presence, links/scams, grouping, search, outbox, notifications). It is Node-safe and unit-tested.
- `src/lib/messagesApi.ts`: the `DmBackend` contract.
- `src/lib/messagesDemo.ts`: `DemoDm`, which runs on the device with the SAMPLE people from the social demo (idb `hybrd:dm-demo:v1`). Sample friends mark your messages delivered and seen, type, and reply, so receipts and typing can be tried. The demo user is `me`. An under-18 demo user gets no adult requests.
- `src/lib/messagesSupabase.ts`: `SupabaseDm` (dm_* RPCs, the private `message-media` bucket with 1 h signed URLs, realtime `postgres_changes` on messages, reactions and my memberships, plus Broadcast on private channels `dm:<conversation id>` for typing and "seen" pings).
- `src/lib/messagesStore.tsx`: `MessagesProvider`/`useMessages()`, inside `SocialProvider` in `main.tsx`. It handles the backend choice, inbox, badge, settings, typing map, a 45 s poll plus a heartbeat, the **offline outbox** (idb `hybrd:dm-outbox:v1`; client UUID = message id, so retries can't duplicate; exponential backoff up to 6 tries, then "Not sent · Retry") and in-app notifications.
- `src/components/Messages.tsx`: bubbles, menus, report/forward/workout sheets, `DmBanner` and `MessagesLink`. `src/pages/Messages.tsx` holds the inbox, chat, new message/group, chat details and privacy settings.
- Routes: `/messages` (`?folder=requests|archived`), `/messages/chat?c=<id>` or `?to=<handle>` (the chat is created on the first send), `/messages/new` and `/messages/settings`. Static copies come from `tools/postbuild.mjs`. Entry points are the phone top-bar chat icon with a badge, the sidebar "Messages" item with a badge, a Social tab, the **Message** button on profiles and the chat icon in the Friends list.
- Media reuses the gallery pipeline. Photos go through `prepareSocialImage` (≤1440 px WebP, metadata stripped) with an 8 MB cap. Videos go through `prepareVideo` (location tags removed, no re-encode) with caps of 50 MB and 3 min. Forwarded media is copied into the destination chat's folder so access follows that chat.

**Notifications:** in-app only for now (a banner plus badges). Every notice goes through `deliverNotice()` in `messagesStore.tsx`. To add **push** later, register a service-worker Web Push subscription (iOS 16.4+ only for installed PWAs, see §3.6) or a native APNs/FCM token into `public.push_subscriptions` (already created, with RLS: own rows only). Then send from a Supabase Edge Function on a `messages` insert webhook. Use `notificationFor()` rules server-side: never include request content, and skip muted, blocked or self.

**Phone top bar:** under 430 px the Local/Sync mode chip collapses to a status dot (the label stays for screen readers and as a tooltip) so Social + Messages + Coach + avatar fit without sideways scroll.

**Tests:** `tools/test-messages.ts` (unit + demo end to end), `tools/sql/test-messages.sql` (RLS/trigger/RPC checks, run by `tools/test-social-sql.sh` after the schema runs twice) and `tools/shoot-messages.mjs` (screenshots `screenshots/phone-messages-*`, desktop two-pane, no sideways overflow).

**Known limits:** no end-to-end encryption. No voice notes, GIF search or message requests' "hidden requests" folder. Push isn't wired up yet. Search on live covers the latest 50 matching messages through `ilike` (add a trigram index or full-text search at scale). The live chat loads the latest 300 messages. Server-side profanity masking isn't done; the client masks before sending, like posts. A minor and an adult in the same group are only checked when someone is added.

## Calls (voice + video in Messages) — built 19 Nov 2026
- **What**: there are 📞 and 🎥 buttons in every chat header. Calls can be 1:1 or group calls of up to **4 people** (WebRTC mesh: everyone sends to everyone, so groups stay small; video bitrate drops as the call grows, from 1.2 Mb/s for 1:1 to 420 kb/s with 4 people).
- **Screens**:
  - A full-screen incoming call with Accept, Decline, and "Voice only" for video calls, plus a Web Audio ringtone (no sound files).
  - The outgoing ringing screen. It times out after 40 s and becomes "No answer" / missed.
  - The in-call screen has mute, camera on/off, flip camera, audio output (only where the browser supports `setSinkId`), voice → video upgrade, a draggable mirrored self view that snaps to corners, a timer, a 3-bar connection quality indicator (RTT / loss / jitter from `getStats`), "Reconnecting…" with an ICE restart, and end call.
  - Minimizing shows a green call bar while you browse.
- **Chat and inbox**: each call gets a card in the chat (missed in red / declined / duration, tap to call back). There's a **Calls** tab in Messages with All/Missed filters and a missed badge, and you can remove calls from it.
- **Safety**: only people you can message can call you:
  - Message requests and blocked accounts can't call.
  - Under-18s can only call friends, which is stricter than messages.
  - "Who can call me" offers People you chat with / Friends only / No one.
  - Do not disturb (1 h / 8 h / until 8 AM / until off) just rings out on the caller's side, so they never learn it's on.
  - There's a Report button on the call screen (ⓘ).
  - A camera/mic explainer shows before the browser asks, with clear per-platform help if access was blocked (and "Use voice only").
- **Honesty**: the app says calls are encrypted in transit peer to peer by WebRTC (DTLS-SRTP) and that calling hasn't had an independent security audit. It also says people in a call can see your IP unless "Protect my IP address" is on, which only appears once a TURN relay is configured. It never claims end-to-end encryption.
- **How it works**:
  - `src/lib/calls.ts` holds the pure rules, state machine, quality, signal validation and errors.
  - `callEngine.ts` runs one `RTCPeerConnection` per person with perfect negotiation. Every connection always has an audio and a video sender: voice calls send a blank canvas track, so switching to video, flipping or turning the camera off is `replaceTrack` with no renegotiation.
  - Signaling uses Supabase Realtime Broadcast on the private channel `call:<id>` (`callsSupabase.ts`).
  - Rings arrive via `postgres_changes` on `call_participants`, with a 12 s poll as a fallback.
  - `callStore.tsx` is the provider, and `components/Call.tsx` is the UI.
  - On the server, the `CALLS` section of `supabase/schema.sql` has the tables, RLS, RPCs and Realtime policies.
  - TURN uses `supabase/functions/turn-credentials` (coturn REST HMAC / Cloudflare / Metered; secrets only as env vars). See SETUP.md §13.
- **Demo mode** (before Supabase): calls are simulated on the device with the SAMPLE people. Their "video" is an animated avatar labelled "SAMPLE · SIMULATED VIDEO" and nothing is sent. Maya and Leo pick up, Ana declines, and the Calls tab has "… calls you" buttons to try an incoming call.
- **Tests**:
  - `tools/test-calls.ts` covers the rules, state machine, cards, quality, ICE, signals, the TURN function, docs guards and the demo end to end.
  - `tools/test-calls-webrtc.mjs` runs real Chrome peer connections through a local coturn: audio packets, video frames, voice→video, flip, camera off, mesh of 3 and 4, 5th person refused, junk signals ignored.
  - `tools/sql/test-calls.sql` covers RLS and RPCs.
  - Screenshots are `screenshots/phone-calls-*.png` and `desktop-calls-*.png` (`tools/shoot-calls.mjs`).
- **Known limits**:
  - No push notifications: a call only rings while HYBRD is open.
  - iOS stops calls when the app is backgrounded or the screen locks.
  - The mesh is capped at 4.
  - Some networks need a TURN relay (§13.4).
  - The audio output picker only works where `setSinkId` exists (not iOS Safari).
  - No call recording, screen share or CallKit/ConnectionService integration.
  - Not independently audited.
  - Next step for scale: an SFU (e.g. Cloudflare Realtime SFU or LiveKit) for bigger groups, plus Web Push / VoIP push for ringing when the app is closed.


## Record › Save & share, privacy (hide start/end) and Settings — v1.4 (Nov 26, 2026)
Request (Jose): (1) let users hide the start and end of routes for privacy and safety; (2) save run/ride/walk/workout stats and a GPS route image after a workout like Strava, share the session with friends or publicly as a HYBRD post, to Facebook, Instagram and X, copy a link, and download it; (3) a professional, user-friendly Settings section holding everything settings-related.
- **Privacy core** — `src/lib/privacy.ts` (pure, tested in `tools/test-privacy.ts`):
  - `trimRoute()` cuts by distance *along the path* at each end: the chosen trim (200 m–1 km; default 400 m; under-18 at least 400 m) plus a seeded random extra of 0–50 % that is different at each end and for every activity. The seed is a per-user secret (`profile.privacy.seed`, made by `newSeed()`), so re-sharing gives the same cut and the cut can't be averaged out.
  - Privacy zones: up to 10 circles (200 m–1.6 km). Each is shifted up to 35 % of its radius in a seeded direction and grown by the shift, so the real spot is still fully covered but isn't the centre. Points inside are removed and the line is split there (no straight line across the gap).
  - `sanitize()` keeps lat/lng (5 decimals ≈ 1 m) + altitude only; timestamps only for the trimmed GPX. `publicRoute()` is the ONE function every share target uses: image, link row, feed post, GPX. The owner always keeps the full route (Download original GPX on the activity page).
  - Defaults: hide start & end ON, visibility Friends, heart rate & calories not shared. Under-18: always on, no Everyone (also enforced in SQL).
- **Save activity** — hold to finish now opens a full page (`components/SaveActivity.tsx`): title (auto "Morning Run" etc.), description, type, effort, up to 6 photos (EXIF stripped, saved to the private Gallery with the workout's photo ids), gear (shoes / bike / other, saved on the profile), who can see it, map privacy for this activity with a "What others see / What you see" preview. Saving goes to `/train/workout/<id>?saved=1`.
- **Activity page** (`pages/WorkoutDetail.tsx`): Saved banner with Share, visibility / privacy / gear pills, description, photos, moving vs elapsed time, a map toggle "Your route / What others see", Edit (same form), Delete (also removes the shared copy). Works for logged / timer workouts too (stats card, no map).
- **Share** (`components/ShareSheet.tsx`, `lib/share.ts`, `lib/shareImage.ts`, `lib/shareLayout.ts`): canvas PNG in 1:1 (1080²), 4:5 (1080×1350) and 9:16 (1080×1920, kept clear of Instagram's top/bottom UI); styles map (OSM tiles darkened, attribution drawn), route only, transparent sticker, stats card. Buttons: HYBRD feed (existing social `createPost` with the image + workout card), Instagram (Web Share with the file where supported, else download + steps), Facebook (sharer.php with the link; or Web Share with the file when there's no link), X (`x.com/intent/post` — opens the composer, posts nothing), Copy link, Save image, GPX (trimmed), More… (system share sheet). Only me → asks who can see it first. Strava-sourced activities can't be shared (Strava API terms).
- **Public link + backend**: `/hybrd/a?id=<uuid>` (`pages/SharedActivity.tsx`) works signed out for Everyone shares via `activity_public()`; local/demo mode explains links need accounts. `supabase/schema.sql` → SHARED ACTIVITIES: table `shared_activities` (trimmed JSON only, v1, ≤ 512 KB, one per workout, 100/day, members only, bans, minors can't go public and are pulled back to Friends if they become minors), 4 RLS policies, `activity_can_view*`, the `activity_public` RPC (handle only if the profile is public or you're friends), private bucket `activity-images` (PNG, 5 MB, `<uid>/<id>.png`). Re-runnable. SQL tests: `tools/sql/test-activities.sql` (39).
- **Settings** — `/settings` + `/settings/:section` (`pages/Settings.tsx`, index + search in `lib/settingsIndex.ts`): 12 sections in 4 groups (You · Training & recording · Connections · App), searchable (every word must match a label, section or keyword; accent/case-insensitive), two-pane on desktop (≥ 900 px), list → page on phones. Reached from the gear icon in the phone top bar, the sidebar, Me, and Record's options sheet. Every settings control moved here (account, profile/body, units incl. max HR / FTP / step length, privacy + zones (Leaflet editor), sounds & voice, recording (auto-pause, map style), goals & plans, devices + Spotify/Strava, messages & calls, data, help & legal, about). Only mi/km and auto-pause stay on Record; they write the same profile fields. Old URLs redirect, keeping ?query and #hash. Strava/Spotify sign-in returns to the page it started from (now /settings/devices; an older saved /me/devices return path still redirects). `.srow` is the settings row class (`.set-row` already belongs to the workout logger).
- **Tests**: `tools/test-privacy.ts` (67), `tools/test-share.ts` (63), `tools/test-settings.ts` (35); browser checks + screenshots in `tools/shoot-record-settings.mjs` (asserts the share image's route starts/ends ≥ 400 m along the path from the real start/end and has no timestamps). `tools/test-record-map.ts` / `shoot-record-map.mjs` updated for the new Save page.
- **Known limits**: Instagram has no web posting API — the image goes through the phone's share sheet (Android Chrome, iOS Safari 15+) or is downloaded and posted from the Instagram app; desktop browsers mostly can't share files. Facebook only takes a link from the web (and no link in local/demo mode). No Open Graph link previews (GitHub Pages is static). Links need accounts (Supabase) to be switched on. Feed posts use the existing social backend, so they follow its friends/public audience rules. Gear distance totals and segment leaderboards are not built.


## Navigation, Messages button and Light / Dark / System theme — v1.5 (Nov 26, 2026)
Request (Jose): (2) move Friends & Stories next to Home and make the Messages icon much more visible; (3) add a dark-mode button for people who like light mode, with Dark for those who prefer it, in Settings. Backup before the work: `/workspace/hybrd-source-pre-theme.tar.gz`.
- **Navigation**: phone bottom bar is now Home · Social · Record (raised centre) · Train · Fuel. Me left the bar; your avatar in the header (`.top-av`) still opens it. Social's badge (pending friend requests) moved onto the nav item (`nav-social-badge`). Desktop sidebar: Home, Social, Messages, Coach, Train, Record, … (every route unchanged; `src/App.tsx` NAV).
- **Messages**: `MessagesLink` (components/Messages.tsx) is a 42px yellow chat button, first item in the phone header on every main screen, with the unread badge (`top-messages` / `dm-badge`). Desktop: a labelled yellow "Messages" pill in a top-right `.desk-bar` (`desk-messages`) plus a sidebar entry with badge.
- **Theme architecture** (`src/lib/theme.ts`, `index.html`, `src/styles.css`): `<html data-theme="light|dark">`. The dark values are the base tokens, `[data-theme="light"]` overrides them. Tokens: surfaces/text (`--bg --card --line --fg --mut …`), yellow family (`--y` brand fill with `--ink` text; `--ya` readable yellow text/icons; `--yc` chart yellow; `rgba(var(--yrgb),.x)` tints), semantic text (`--ok-t --bad-t --warn-t …`), tints, `--sheet --inset --track --bar --shadow`. ~215 hard-coded colours in styles.css and the SVG/chart colours in TSX were converted to tokens; no per-screen overrides. Always-dark "immersive" surfaces (`.recmap .call-screen .call-bar .s-story .gv .dm-viewer`) are given the dark tokens by scope, so they stay dark in Light mode.
- **Pref**: `hybrd:theme` in localStorage = light | dark | system (default **system**; change `DEFAULT_PREF` in theme.ts to default to dark), mirrored to `profile.theme` (jsonb blob → syncs to other devices; a synced value wins on load, `ThemeSync` in App.tsx). The inline script in index.html sets `data-theme`, `color-scheme`, the `theme-color` meta (#0a0a0a / #f4f4f1) and the iOS status-bar style before first paint; `useTheme()` keeps the tab in sync, and System follows `prefers-color-scheme` live.
- **Settings › Appearance**: Light / Dark / System radio tiles with previews (`theme-pick`, `theme-light|dark|system`), searchable ("dark mode", "night", "theme"), quick card on Settings home; route `/settings/appearance` added to postbuild.
- **Accessibility**: light palette checked for WCAG AA in `tools/test-theme.ts` (text tokens ≥4.5:1 on cards; chart/indicator colours ≥3:1). `tools/audit-theme.mjs` walks ~45 routes at phone and desktop in both modes and flags text below AA.
- **Tests / tools**: `tools/test-theme.ts` (63), `tools/shoot-theme.mjs` (43 browser checks: no flash, meta tags, System live, persistence, nav order, overflow at 320/360/430, sheets, desktop) and the screenshots listed in the report; `tools/serve.mjs` takes `DIST=/path` to serve a copied build.
- **Known limits**: web manifest `background_color`/`theme_color` are static dark (an installed PWA's splash screen is dark even in Light mode); the Spotify embed and map tiles stay as the provider renders them; the Record map and calls are always dark; share images are unchanged; disabled yellow buttons dip under 4.5:1 by design.


## Safety & account controls: report, restrict, remove, time off, delete, appeals — v1.6 (Nov 26, 2026)
Request (Jose): report user / report content / restrict messaging / remove content / suspend account ("I need time off" + resume) / delete account with 30 days to reopen / appeal moderation decisions. Built, not deployed.
- **Core** — `src/lib/safety.ts` (pure rules: reasons, priorities, guidelines text, status precedence deletion > suspended > paused, appeal window, report limits, unsend window 24 h), `safetyApi.ts` (types, mappers, friendly errors), `safetyDemo.ts` (on-device demo incl. SAMPLE moderation queue), `safetySupabase.ts` (RPCs; delete re-auths with the password), `safetyStore.tsx` (`SafetyProvider`, wraps `SocialProvider`).
- **UI** — `components/Safety.tsx` (report sheet + confirmation with 988 / child-safety help, removed-content notice, appeal sheet, AccountGate "Welcome back" / "Reopen account?" / moderator suspension, banners, `useCanInteract`, `useRestricted`); `pages/Safety.tsx` (Settings › Safety, Time off, Delete account, Guidelines, How reporting works, `/moderation`). Report entry points in Social posts/comments/stories/profile/friends, Messages (chat, info, message, media), Call, SharedActivity.
- **Restrict** — `dm_restricts`; folder computed client-side (`folderOf(conv, me, restricted)`), server hides seen_at / presence and refuses calls; Supabase client skips typing/read broadcasts to restricted chats.
- **Backend** — `supabase/schema.sql` SAFETY section (account_state, moderation_actions, appeals, dm_restricts; RLS on all; rate-limited anonymous reports; mod_queue / mod_act / appeals / pause / deletion RPCs), re-runnable. `supabase/functions/purge-accounts` deletes storage files + auth users after 30 days (secret in `PURGE_SECRET`, cron via pg_cron + pg_net + Vault). SETUP §15.
- **Tests** — `tools/test-safety.ts` (85), `tools/sql/test-safety.sql` (in `test-social-sql.sh`), `tools/shoot-safety.mjs` (67 browser checks, screenshots `phone-safety-*`, `desktop-safety-*`). `audit-theme.mjs` now walks the safety routes and skips disabled controls (WCAG 1.4.3 exemption).
- **Known limits** — live flows need schema + Edge Function + cron set up; demo moderator side is simulated; no push notifications; shared-activity "delete" = set to Only me; restricted incoming calls are refused server-side only (demo has no incoming-call restrict); legal copy is original but not lawyer-reviewed; CyberTipline reporting duty is documented, not automated.


## v1.7 — Legal (2026-11-26)
- **Docs** — `src/legal/{terms,privacy,health-data,disclaimer,dmca,delete-account}.md`, original plain-English drafts mapped to real data flows (no analytics/ads/cookies; Supabase; Strava/Spotify tokens on device; OSM/OpenFreeMap; Open Food Facts/USDA; STUN/TURN; 30-day deletion purge; 24 h stories). Placeholders `[[KEY]]` filled from config.js; never invented. Exported to `/workspace/hybrd-legal/` by `tools/export-legal.ts`.
- **App** — `src/lib/legal.ts` (versions, accept/re-accept rules, consents, min age, placeholders), `src/lib/markdown.ts` (tiny parser), `src/components/Legal.tsx` (Markdown, Clickwrap, LegalGate, ConsentCard/ConsentGate, DataConsentsCard, LegalLinks), `src/pages/Legal.tsx` (hub + doc pages, public before onboarding). Clickwrap on welcome + sign-up; age < minAge blocked; ConsentGate on /mind (health) and /record (location); Settings › Privacy consents; Help/About links.
- **Backend** — `schema.sql` LEGAL: `legal_acceptances` + `legal_record_acceptance` RPC (security definer, rate-limited, own-row read).
- **Tests** — `tools/test-legal.ts` (73), `tools/sql/test-legal.sql` (14), `tools/shoot-legal.mjs` (screens `phone-legal-*`, `desktop-legal-*`). All shoot scripts now tick the clickwrap before "Get started".
- **Known limits** — not lawyer-reviewed; server social age floor still 13 (client enforces minAge); Routes "locate" not consent-gated; placeholders show until config.js filled; `public/config.js` template gained keys (merge on deploy). Not deployed; zip/tarball not rebuilt.
- **v1.7 addendum** — MapView auto-locate now needs the location consent ("Locate me" button stays a user action); indoor-bike Record (`type=indoor-cycle` / `kind=indoor`) skips the location gate; gallery count chips opacity .85 (theme audit contrast fix); shoot-messages teen run uses minAge 13 via intercepted config.js. Pre-existing stale checks (not caused by v1.7): shoot-music (Spotify UI moved off /me), shoot-backyard-units (no unit toggle on /me), shoot-indoor-bike (case-sensitive label regex; Program sessions), shoot-devices ("Start Run" label).
- **v1.7 owner details (Nov 26, 2026)** — Filled per Jose: operator José Manuel Cruz Ortiz (individual dba HYBRD); hybrdbeast@gmail.com for support, privacy, DMCA and all notices (email only, no postal address; arbitration notice §19.1 and opt-out §19.8 by email); DMCA agent same name/email; Ohio law, Delaware County, Ohio venue + small claims (or user's home county); effective/last updated Nov 26, 2026; US only (Terms §2 + Privacy §12); backups up to 30 days; minAge 18. Values baked into `src/legal/*.md` (no tokens left) and in `LEGAL_DEFAULTS` + `public/config.js` (supportEmail also set). Draft banner removed. Tests: test-legal 80/80; shoot-legal adds `phone-legal-terms-optout-governing-law`, `phone-legal-terms-contact` and a no-placeholder scan of all six pages.

- **Operator personal name removed from the app and legal documents (Dec 2, 2026, America/New_York)** — At the owner's request, the operator's personal full name was removed from user-facing app copy (Me / About), the first-name onboarding placeholder, demo message copy, `src/legal/*.md`, `LEGAL_DEFAULTS` in `src/lib/legal.ts`, `public/config.js`, SETUP.md owner-details, and the `/workspace/hybrd-legal/` export. The operator is now identified as HYBRD. Ohio law, Delaware County venue, US-only, 18+, email-only notices and 30-day backup retention are unchanged. Document "Last updated" and `legalLastUpdated` set to December 2, 2026; `LEGAL_VERSIONS` for terms, privacy and health bumped to 2026-12-02 so existing users get the re-accept prompt. Not committed, pushed or deployed pending approval.

- **More Beginner and Advanced (Expert-tier) workouts (Dec 2, 2026, America/New_York)** — Request (Jose): deep-search the web and add more beginner and advanced workouts. Built, not committed or deployed. Programs hold the workouts: each *session* in a program is one workout, so this adds 13 programs = 52 workouts (21 Beginner, 31 Expert). The app's top tier is named **Expert** (the "Advanced" workouts); the exercise library separately has an "Advanced" level.
  - **Counts (programs / workouts)** — before: Beginner 4/11, Intermediate 4/16, Expert 5/26, All-levels 2/7 (total 15/60). After: Beginner 10/32, Intermediate 4/16, Expert 12/57, All-levels 2/7 (total 28/112). New disciplines: Rucking (Beginner + Expert). Exercises 62 → 69 (ruck, incline walk, step-up, negative pull-up, bird dog, side plank, hill sprint).
  - **New Beginner programs** (`src/data/plusBeginner.ts`) — HYROX First Race Starter, Rucking Starter, Hybrid Starter: Strength + Engine, Low-Impact Cardio Starter, First Pull-Up & Push-Up Path, Beginner Run Skills.
  - **New Expert programs** (`src/data/plusExpert.ts`) — Expert Rucking, Expert HYROX: Half-Race Blocks & Pace Lab, Expert Hybrid: Erg-Run Couplets & Heavy Lower, Expert Calisthenics: Weighted Strength & Density, Expert Running: Hills, Short Intervals & Progression Long Runs, Expert Cycling: Polarized Intervals & Sprints, Expert Conditioning: Tabata, Sprints & Engine Pyramids.
  - **Schema (additive, optional)** — `Session.warmup/cooldown/easier/harder/cues`, `Program.equipment/audience`. Rendered on the program page (who it's for, equipment pills, warm-up, cool-down, easier/harder, form cues, beginner safety note). Existing programs unchanged. `expert.ts` now exports its plan helpers (`warm`, `cool`, `reps`, `strides`).
  - **Train UI** — discipline filter (`?discipline=`), program search (name, summary, session names, equipment), count line, "N workouts" pill; for Beginner/Intermediate the program grid comes before the Indoor Bike / Race Simulator / Ultra promos (those move under "More ways to train"). Exercise search placeholder shows the live exercise count.
  - **Sources** — 16 new entries in `src/data/sources.ts`, all opened/verified 2 Dec 2026: ACSM 2009 progression models, ACSM 2011 quantity & quality, HYROX Season 26/27 Singles Rulebook (loads/order unchanged from 25/26; new in 26/27: an incomplete station — fewer than 4 sled lanes, fewer than 100 wall-ball reps, under 980 m on the SkiErg/rower — is a disqualification), Brandt et al. 2025 (first HYROX study), Orr et al. 2021 (load carriage), Seiler 2013, Stöggl & Sperlich 2014, Buchheit & Laursen 2013, Tabata 1996, Gibala 2012, Gillen 2016, Nielsen 2014, Kikuchi & Nakazato 2017, Fyfe 2014, Murlasits 2018. Percent-of-body-weight ruck loads and over-under run tempo are labelled as coaching rules of thumb, not study results.
  - **Not changed** — existing programs still say "HYROX 25/26 rulebook" in `ProgramDetail` and the `hyrox-rulebook` source (the verified 26/27 loads are identical; wording left for owner review); Coach (`src/lib/coach.ts`) still maps to the original sessions only (new programs are browsable/loggable but not yet in Coach schedules).
  - **Tests** — `tools/test-programs.ts` (new; schema, ids, exercises, sources, plan minutes, timers, new-exercise fields, no personal name), `tools/test-expert.ts` updated (expert/base program counts), `tools/shoot-programs.mjs` (browser checks + preview shots), `tools/shoot-expert.mjs` expert tile count 5 → 12. All `tools/test-*.ts` pass; `npm run build` clean.

- **HB-1 + HB-2 deploy prepared (Dec 2, 2026, America/New_York)** — Jose approved going live with the operator-name removal and the new Beginner/Expert workouts. `npm run build` was clean. Packages: `/workspace/hybrd-dist-latest.zip`, `/workspace/hybrd-source-latest.tar.gz`. Local fast-forward commits are ready on `/tmp/hybrd-deploy` (`main` = `58e2aab2846eecd05ab954b8a2be31c599e10c20`, `source` = `4dfbadfc34341b0427db0556f13277e0737b51a6`), parents are the current `origin/main` (`be45973`) and `origin/source` (`c332bce`). The box `git`/`gh` CLI is not logged in, so the push to `Cryp2X1/hybrd` was not completed in this step (no force used). Live site still serves the 26 Nov 2026 v1.7 build until those commits are pushed.

- **Deployed HB-1 and HB-2 to GitHub Pages (Dec 2, 2026, 6:54 AM America/New_York)** — Jose approved. Fast-forward pushes (no force): `main` `58e2aab2846eecd05ab954b8a2be31c599e10c20`, `source` `bd2f9ee9786a35f442f505a5f30abb77e9adc31f`. Pages workflow `pages-build-deployment` run 46875830885 succeeded. Live https://cryp2x1.github.io/hybrd/ serves `assets/index-Nh-1mLAb.js` (matches `dist/index.html`). HTTP 200 on `/hybrd/`, `/hybrd/train/`, `/hybrd/legal/`, `/hybrd/legal/terms/`, `/hybrd/legal/privacy/`, `/hybrd/config.js`. Live `config.js` has `legalName: 'HYBRD'` and `dmcaAgentName: 'HYBRD'` with no personal full name.

## Brand lockup subtitle — TRAIN · TRACK · FUEL (Dec 2, 2026, America/New_York)

Request (Jose): add the approved `TRAIN · TRACK · FUEL` subtitle under the HYBRD wordmark, keeping the app’s existing aesthetics (header proportions, yellow Messages button alignment, no crowding on 320–390 px phones, readable in Dark and Light).

- **Shared lockup** — new `Brand` component in `src/components/ui.tsx`. Yellow `H` mark + Anton wordmark, with a subtle JetBrains Mono tagline (`var(--mut)`) and accent-coloured mid-dots (`var(--ya)`, the theme’s yellow/gold token — readable on both Dark and Light).
- **Where it appears:** mobile top header, desktop sidebar, loading splash, Onboarding/Welcome (the old hero kicker of the same words was removed so it isn’t doubled), standalone Legal bar, and the public shared-activity header. The sidebar footer no longer repeats the same line under the logo. Settings › About still shows the version line as before.
- **Narrow phones:** at ≤360 px the wordmark + tag hide (same as the previous “H mark only” behaviour) so the Messages button and nav icons stay aligned with no wrap or sideways scroll. At 361–430 px the tag shrinks slightly and stays on one line.
- **Not deployed** in this step — Jose will review preview screenshots first.

## Brand tagline flush under the HYBRD wordmark (Dec 2, 2026, America/New_York)

Request (Jose): `TRAIN · TRACK · FUEL` must completely fit under the HYBRD wordmark — never wider.

- The previous pass sized the lockup to the tagline, so the wordmark box looked as wide as the tag while the HYBRD letters themselves were narrower (the tag stuck out past the D).
- Fix: `.brand-lockup` / `.brand-name` use `width: max-content` so the stack is the true wordmark width; the tag uses `width: 0; min-width: 100%; max-width: 100%` and `justify-content: space-between`, with font-size `.25em` of the wordmark (and tight tracking) so the words + accent dots stay inside that width and sit flush left-to-right under HYBRD. Scales automatically at 22px (phone header), 26px (onboarding / legal / share / splash) and 30px (desktop sidebar).
- Not deployed — Jose will review the new `brand-fit-*.png` previews first.

- **Deployed HB-3 to GitHub Pages (Dec 2, 2026, 8:00 AM America/New_York)** — Jose approved the fitted TRAIN · TRACK · FUEL lockup. Fast-forward pushes (no force): `main` `e1dbae4107990eb920ccdd3f2527e392e7c8d22b`, `source` `08f2d0b3a7cdea175190000ba7c295abf73e994f`. Pages workflow `pages-build-deployment` run 46886770864 succeeded. Live https://cryp2x1.github.io/hybrd/ serves `assets/index-Bzp1Mses.js` (matches `dist/index.html`). HTTP 200 on `/hybrd/`, `/hybrd/train/`, `/hybrd/legal/`, `/hybrd/legal/terms/`, `/hybrd/legal/privacy/`, `/hybrd/config.js`.

## Mobile top header overlap fix (Dec 2, 2026, America/New_York)

Request (Jose): on a real iPhone Home screen the yellow Messages button sat on top of the “R”/“D” of HYBRD and covered FUEL, because the right-side cluster (Messages + Coach label + a wrapping LOCAL MODE pill + Settings + avatar) was too wide.

- Cause: compact header rules (`LOCAL MODE` collapsed to a dot, “Coach” label hidden, tighter gaps) only applied at `max-width: 430px`. The mobile top bar is visible up to 959px, so larger iPhones (e.g. 440px Pro Max) and any viewport just over 430px still showed the full Coach label and a wrapping “LOCAL MODE” pill, which overflowed left over the brand. Extra left/right margins on the buttons also stacked on top of `gap`.
- Fix (CSS only, `src/styles.css`): for every width the topbar is shown (`max-width: 959px`), the brand lockup is `flex: 0 0 auto` (no shrink), the LOCAL MODE chip is hidden (it already lives in Settings and the desktop sidebar), button margins are zeroed in favour of a single gap, pills don’t wrap, and the Coach label is icon-only below 700px. Verified with no overlap and ≥8px between the brand and Messages at 360, 375, 390, 414, 430 and 440 in Dark and Light.
- Not deployed in this step — Jose will review preview screenshots first.

- **Deployed mobile header overlap fix to GitHub Pages (Dec 2, 2026, 8:26 AM America/New_York)** — Jose approved. Fast-forward pushes (no force): `main` `dc447cd9772f3f1edbe108b7f25e18f0325488dc`, `source` `15f1b60284e916ecb10079d6f4a21d6527a90d4c`. Pages workflow `pages-build-deployment` run 46891284953 succeeded. Live https://cryp2x1.github.io/hybrd/ serves `assets/index-9hGrw-_G.js` and `assets/index-ecZc95Vp.css` (matches `dist/index.html`). HTTP 200 on `/hybrd/`, `/hybrd/train/`, `/hybrd/legal/`, `/hybrd/legal/terms/`, `/hybrd/legal/privacy/`, `/hybrd/config.js`.

## Monthly Challenges & Rare Trophies (Dec 2, 2026, America/New_York)

Request (Jose): a challenges section with monthly challenges; completing them earns trophies, and the harder you go the rarer and more special the trophy.

- **Route & entry points:** new `/challenges` page (lazy) with **This Month** and **Trophy Case** tabs; `Challenges` added to the desktop sidebar (after Train). Mobile bottom nav untouched (Home, Social, Record, Train, Fuel) — on phones it's reached from the Home + Train entry cards (`ChallengesCard`) and the Me › Trophy Case shelf (`TrophyShelf`) + Me shortcut row. `challenges` added to `tools/postbuild.mjs` (→ `dist/challenges/index.html`).
- **Logic (`src/lib/challenges.ts`, pure):** deterministic monthly lineup = 12 themes (one per calendar month) + one tier challenge per discipline family (Running, Calisthenics & Strength, Cycling, HYROX & Hybrid Engine, Rucking & Walking, Consistency; 2–3 variants each, rotating by absolute month) + 3 rotating elite feats (Epic/Legendary, e.g. Hybrid Apex Month, HYROX Engine Crucible, Calisthenics Grind) + 1 rotating Mythic + the Mythic Triple Crown every month. Tier challenges have 4 targets (Common → Rare → Epic → Legendary); going further upgrades the same trophy. Progress comes only from the user's real workouts in that calendar month (distance, time, sessions, reps, active days, streak, RPE 8+); rest days and deleted workouts don't count. Rucks = walk/hybrid/cardio titled "ruck" or from a rucking program. No participant counts or leaderboards.
- **Trophies:** awarded only for joined challenges; stored in `profile.challenges` (`{ v, joined: {YYYY-MM: ids[]}, trophies[] }`), so they sync with the profile JSON — no new table. Never downgraded or removed; leaving keeps what you earned. `ChallengeWatcher` (mounted in App) re-checks this month + last month (late workouts on the 31st still count) and shows one unlock banner per event (the rarest one plus "+N more").
- **Art (`src/components/Trophy.tsx`):** bespoke SVG per rarity — Common bronze cup / brushed-steel ring, Rare silver on a cobalt hex crest with stars, Epic gold over a solar burst with laurels, Legendary obsidian shield with HYBRD electric-yellow edges, arcs and bolts, Mythic prismatic crowned cup on an apex halo with the H chevron. The discipline glyph is on the cup. Locked trophies are theme-aware silhouettes. Styles are in `src/challenges.css` (rarity tokens per theme), so the token-only checks on `styles.css` still pass.
- Tests: `tools/test-challenges.ts` (90 checks). `tools/test-theme.ts` desktop-nav check updated to 12 items including `/challenges`. Previews: `tools/shoot-challenges.mjs` (the browser clock is set to Dec 20, 2026 with seeded demo workouts).
- Not deployed in this step — Jose will review the previews first.

- **Deployed HB-4 Monthly Challenges & Trophy Case to GitHub Pages (Dec 2, 2026, 9:28 AM America/New_York)** — Jose approved. Fast-forward pushes (no force): `main` `3256e35f388340807d948b04a1f3d76974ac688f`, `source` `c6c27d00303f0b077e58ab08fee9a2c51293b189`. Pages workflow `pages-build-deployment` run 46902760203 succeeded. Live https://cryp2x1.github.io/hybrd/ serves `assets/index-0y1OqYFy.js` and `assets/index-DcjirW5a.css` (matches `dist/index.html`). HTTP 200 on `/hybrd/`, `/hybrd/challenges/`, `/hybrd/train/`, `/hybrd/legal/`, `/hybrd/legal/terms/`, `/hybrd/legal/privacy/`, `/hybrd/config.js`.

## Supabase free-tier backend + link-limited Private Beta (Dec 3, 2026, America/New_York)

Request (Jose): hook HYBRD to Supabase's free tier to test full functionality (accounts, friends, messages, calls, stories, shares) and make the site public but link-limited as a private beta before the app stores.

- **Supabase project:** new `hybrd-beta`, ref `mlewgbvdwkvmajsigphz`, region `us-east-2` (Ohio), org "Cryp2X1's Org" on the **Free** plan (`get_cost` = $0/month; no cost confirmation, no add-ons). The org's other project "Workouts App" (`djllckarjnhhrpfplucb`) belongs to an older, different app (`activities`/`kudos`/`profiles(name,username,weight_kg)`) and was left untouched.
- **Schema:** `supabase/schema.sql` applied as one migration `hybrd_schema_v1_7`. Verified: 51 public tables, all with RLS on; 147 public + 15 storage policies; realtime policies `dm_broadcast_read/write`, `call_broadcast_read/write`; private buckets `user-media` (50 MB), `social-media` (8 MB), `message-media` (50 MB), `activity-images` (5 MB); `supabase_realtime` publishes `messages`, `message_reactions`, `conversation_members`, `calls`, `call_participants`, `notifications`. `anon` has no table SELECT (REST returns 42501); `activity_public` RPC is executable by anon for public share links. Advisors: by-design SECURITY DEFINER RPC warnings, 5 mutable search_path warnings, `social_bans` RLS-without-policy (moderator-only) — not changed.
- **Client config:** `public/config.js` → `supabaseUrl` + the **publishable** key (`sb_publishable_…`). No secret/service key anywhere.
- **Calls:** signaling = Supabase Realtime private Broadcast channels `call:<id>` + `calls`/`call_participants` in the publication; media P2P via free public STUN (Google + Cloudflare). No TURN configured (`turnFunction` empty) → calls on strict NAT / some mobile carriers may fail until a TURN relay is added (SETUP §13.4).
- **Not settable via MCP (dashboard):** Auth › URL Configuration (Site URL `https://cryp2x1.github.io/hybrd/`, redirect `https://cryp2x1.github.io/hybrd/**`); optional Auth › Email "Confirm email" off for frictionless beta sign-up (currently on; built-in mailer is heavily rate-limited); Realtime › Settings "Allow public access" off.
- **Beta gate:** `src/lib/beta.ts` (pure) + `src/components/BetaGate.tsx` + `src/beta.css`. `config.js`: `betaGateEnabled: true`, `betaInviteCode: 'HYBRD-BETA-26'`. `?invite=CODE` is captured in `main.tsx` before render, stored in `localStorage['hybrd:beta-unlock']`, and removed from the URL. Code is case-insensitive; changing it re-locks old unlocks. Always open: `/legal*`, `/a` shared links (and `/shared/*`), and Supabase email landings (`?next=`). Client-side soft gate only; data protection is Auth + RLS.
- **Search engines:** `public/robots.txt` (Disallow: /) + `<meta name="robots" content="noindex, nofollow">` (+ googlebot) in `index.html`.
- **BETA tag:** desktop sidebar next to the brand lockup and Settings › About; not in the phone top bar.
- **Tests:** new `tools/test-beta.ts` (27) and `tools/shoot-beta.mjs` (20 browser checks). All 24 `tools/test-*.ts` pass; `npm run build` clean. Previews in `/workspace/hybrd-preview/beta-*.png`.
- Not committed, pushed or deployed — Jose will review previews first.

- **Deployed HB-5 Supabase-connected Private Beta to GitHub Pages (Dec 3, 2026, 5:57 AM America/New_York)** — Jose approved. Fast-forward pushes (no force): `main` `42cd92f20e842baa0a06773167ec28752602caa2`, `source` `14752f135aeab5b0a56942b1e9a56a2dee1b20e6`. Pages workflow `pages-build-deployment` run 47091063922 succeeded. Live https://cryp2x1.github.io/hybrd/ serves `assets/index-T7oT85nk.js` and `assets/index-CUrxBXbi.css` (matches `dist/index.html`) and `<meta name="robots" content="noindex, nofollow"`. Live `config.js` has `https://mlewgbvdwkvmajsigphz.supabase.co`, the publishable key, `betaGateEnabled: true`, `betaInviteCode: 'HYBRD-BETA-26'`, and `legalName: 'HYBRD'` (no `service_role`). HTTP 200 on `/hybrd/`, `/hybrd/robots.txt`, `/hybrd/challenges/`, `/hybrd/train/`, `/hybrd/legal/`, `/hybrd/legal/terms/`, `/hybrd/legal/privacy/`, `/hybrd/config.js`.


- **Full-screen signed-out auth gate (Dec 3, 2026, America/New_York)** — Request (Jose): the share link should open completely signed off (Sign in / Sign up), not a leftover local profile. When Supabase is configured and no user is signed in, the app now shows a full-screen branded Sign in / Create account screen (Brand + Beta tag + tabs + form + legal links) with no sidebar, topbar, bottom nav, or profile avatar. A leftover IndexedDB `hybrd:local:profile` with `onboarded: true` is ignored until someone signs in. Public `/legal*` and shared `/a` routes stay open. Signed-in users who have not onboarded still get Onboarding, with “I already have an account” hidden. Sign out clears the session, lands on `/sign-in`, and a Sign out button was added on the main Settings screen (in addition to Settings › Account & security). Local mode (no Supabase config) is unchanged. `npm run build` exit 0. Playwright against `dist` at `/hybrd/` (fresh + stale local profile) confirmed 0 `.side-nav` / `.topbar` / `.top-av` and 0 console/page errors. Previews: `/workspace/hybrd-previews/auth-landing-desktop.png`, `auth-landing-mobile.png`, `auth-signup-desktop.png`. Not committed, pushed or deployed — waiting for Jose’s approval.

- **Deployed full-screen signed-out auth gate to GitHub Pages (Dec 3, 2026, 7:41 AM America/New_York)** — Jose approved (“Deploy live now” on t24s2). Fast-forward pushes (no force): `main` `f9878de2890cf17140a5e644e15f8dca3dcba9d4`, `source` `a779d7d4796c27d6e9550f25ff0d65b7d8b2e8ad`. Pages workflow `pages-build-deployment` run 47108098844 succeeded (status `built`, conclusion `success`, commit `f9878de2890cf17140a5e644e15f8dca3dcba9d4`). Live https://cryp2x1.github.io/hybrd/ serves `assets/index-z8qcvgsA.js` and `assets/index-DxWbVTOC.css` (matches `dist/index.html`; Last-Modified Thu, 03 Dec 2026 12:41:50 GMT). HTTP 200 on `/hybrd/`, `/hybrd/?invite=HYBRD-BETA-26`, `/hybrd/config.js`, and the new JS/CSS assets. Release archives: `/workspace/hybrd-releases/hybrd-dist.zip`, `/workspace/hybrd-releases/hybrd-source.tar.gz`.

## 2026-12-03 — Mobile media (camera / library / iOS video)
- Messages composer: attach button now opens a menu: Photo/Video library (`image/*,video/*,.mov,.mp4,.m4v,.webm,.heic,.heif`, no capture), Take photo (`image/*` capture=environment), Record video (`video/*` capture=environment). Android's Photo Picker hides the camera for a plain image/video input, hence the explicit capture inputs.
- Messages `onFile` now treats a file as video if `videoMime()` recognises the extension (iOS can give empty/generic `file.type` for .MOV); previously it fell into the image path and failed. Added a "Preparing…" status row.
- Social create: Library (`image/*,.heic,.heif`) + Take photo (capture) buttons. Posts/stories are photo-only (social-media bucket is images, 8 MB) — video posts NOT implemented.
- Supabase buckets checked on hybrd-beta: message-media & user-media already allow video/quicktime, 50 MB; no change needed.
- Verification: tools/verify-media.mjs (needs tools/serve.mjs on :4173). Previews in /workspace/hybrd-previews/media-*.png.

## 2026-12-03 — iOS/Android video send path (end-to-end)
- Live hybrd-beta logs (2026-12-03 ~10:35–10:45 AM Eastern): no storage 4xx/5xx, no postgres message errors, zero `.mov` / `video/quicktime` uploads in 24h. The only video in `messages` is `video/mp4` (18 MB, 11s) from Android user `young` at 10:35 AM Eastern. iPhone user `jm.fit` uploaded only JPEGs (successful POST 200) — no iOS video upload ever reached Storage, so the failure is client-side before `storage.upload`.
- Live `message-media` RLS (unchanged, already correct): insert requires foldername[2] = auth.uid() and `dm_is_active(conversation id)`; select via `dm_can_read_object`; delete own. Bucket allows `video/quicktime`, 50 MB. `messages` constraints: kind in (text,image,video,workout,system); body <= 2000; trigger `messages_before_insert` requires media.path like `<conv>/<sender>/%`.
- Fixes: `detachBlob()` always copies the picked File (iOS can invalidate a photo-library File after the input is reset) and sets an explicit MIME (`video/quicktime` for .mov). `prepareVideo` uses it. Send now *awaits* the outbox upload for media, shows "Uploading video…" on the attachment chip and a busy Send button, toasts the real error on failure (and keeps the attachment so it can be retried), and changes the old "Video · location data removed" label (which looked like an error) to "Video ready to send".
- `tools/verify-media.mjs` now covers the mocked send-failure toast + successful send path.

## 2026-12-03 — Deployed iOS video send + camera/library options to GitHub Pages (10:15 PM America/New_York)
- Jose approved (“Deploy live now” on t25s2). Fast-forward pushes (no force): `main` `698ecd29d7d858bfdd485d350b35407a77018999`, `source` `6b84405d0f52e1c5a97b04cbb4e464ca598add3f`.
- Pages workflow `pages-build-deployment` run 47257797750 succeeded (status `completed`, conclusion `success`, commit `698ecd29d7d858bfdd485d350b35407a77018999`).
- Live https://cryp2x1.github.io/hybrd/ serves `assets/index-De54LelD.js` and `assets/index-DxWbVTOC.css` (matches `dist/index.html`; Last-Modified Fri, 04 Dec 2026 03:15:52 GMT = 10:15:52 PM Eastern). HTTP 200 on `/hybrd/`, `/hybrd/?invite=HYBRD-BETA-26`, `/hybrd/config.js`, and the new JS/CSS assets.
- Release archives: `/workspace/hybrd-releases/hybrd-dist.zip`, `/workspace/hybrd-releases/hybrd-source.tar.gz`.

## 2026-12-03 — PWA service worker stuck on old JS (not deployed yet)

- Report (10:35 PM America/New_York): after the 10:13 PM deploy of main `698ecd2` (JS `assets/index-De54LelD.js`), Jose’s iPhone Messages composer still showed the old label “Video · location data removed” and the old gallery + bolt layout. The new build says “Video ready to send” and has the attach menu — the phone was running cached old JS.

- Live check at ~10:47 PM Eastern (no new deploy): https://cryp2x1.github.io/hybrd/ still serves `assets/index-De54LelD.js` + `assets/index-DxWbVTOC.css`. Live `sw.js` precache lists those same hashed assets. `index.html` and `sw.js` both have GitHub Pages `Cache-Control: max-age=600` (Last-Modified Fri, 04 Dec 2026 03:15:52 GMT = 10:15:52 PM Eastern). `registerSW.js` is HTTP 404 (expected: `injectRegister: false`).

- Root cause: `registerType: 'autoUpdate'` with `injectRegister: false` means VitePWA does **not** inject `workbox.skipWaiting` / `clientsClaim` into the generated SW (those are only auto-set when injectRegister is auto/null). The live SW only has `message` → `SKIP_WAITING` → `self.skipWaiting()` — no install-time `skipWaiting()`, no `clients.claim()`. The live client is `registerSW({ immediate: true })` from `virtual:pwa-register` with autoUpdate=`true`, which listens for Workbox `activated` and reloads, but does **not** call `messageSkipWaiting()` (it expects the SW to skip itself). A newly installed SW therefore stays `waiting` forever, and the old SW keeps serving the precached old `index.html` + old JS. iOS Home Screen also rarely re-checks `sw.js`; Pages’ 10-minute cache can hide a new `sw.js` for up to 10 minutes even when a check does run. No `updateViaCache: 'none'`, no visibility/focus/periodic `registration.update()`.

- Fix (in the local tree, **not deployed** — wait for Jose’s approval):
  - `vite.config.ts` workbox: explicit `skipWaiting: true`, `clientsClaim: true`, `cleanupOutdatedCaches: true` (still `registerType: 'autoUpdate'`, `injectRegister: false`).
  - New `src/lib/pwa.tsx`: register `${BASE_URL}sw.js` with `updateViaCache: 'none'`; `registration.update()` on load, `visibilitychange`/`focus`, and every 45 minutes; `controllerchange` reloads once; `sessionStorage` key `hybrd:sw-reloaded-at` (10s) guards reload loops; `holdAppReload('dm-send')` / `releaseAppReload` in Messages media send defers reload mid-upload and shows a “Update ready — tap to refresh” banner (`UpdateBanner`).
  - Settings footer + About: `HYBRD 1.5.0 · Build 2026.12.03-sw` (`data-testid="app-build"` / `app-build-about`). Constants: `APP_VERSION='1.5.0'`, `APP_BUILD='2026.12.03-sw'`.
  - GitHub Pages cannot set no-cache headers; `updateViaCache: 'none'` is the SW-check workaround.

- Verification (local, not live): `npm run build` exit 0. Dist JS `assets/index-DRNJGxMl.js`, CSS `assets/index-BnEa5NCU.css`. Generated `sw.js` contains `self.skipWaiting(),s.clientsClaim()` and `cleanupOutdatedCaches`. `tools/verify-pwa-update.mjs` (old SW without skipWaiting controlling the page, then new SW served): page picked up `NEW_BUILD_MARKER` automatically; FAILS: 0, ERRORS: none, exit 0. `tools/verify-media.mjs` (bypass SW + terms checkboxes): FAILS: 0, ERRORS: none, exit 0.

- After this is deployed, phones still on the *current* live SW will get the new logic only once they fetch the new `sw.js` once. The new worker calls `skipWaiting()` itself, so it does not depend on the old SW posting `SKIP_WAITING`. First try: fully close and reopen the tab/app twice. If the composer is still the old one, clear site data for `cryp2x1.github.io` (may sign them out — invite `HYBRD-BETA-26`). Confirm the build string in Settings: `HYBRD 1.5.0 · Build 2026.12.03-sw`.

## 2026-12-03 — Deployed PWA auto-update (skipWaiting/clientsClaim + build string) to GitHub Pages (10:52 PM America/New_York)
- Jose approved (“Deploy live now” on t27s3 at 10:50 PM Eastern). Fast-forward pushes (no force): `main` `3a9ddf5e7861e490bfecd96a2d6c8a0aee6a2be8`, `source` `2cdb4fac435fb55bd0d478845591466ee2eab847`.
- Pages workflow `pages-build-deployment` run 47262377834 succeeded (status `completed`, conclusion `success`, commit `3a9ddf5e7861e490bfecd96a2d6c8a0aee6a2be8`).
- Live https://cryp2x1.github.io/hybrd/ serves `assets/index-DRNJGxMl.js` and `assets/index-BnEa5NCU.css` (matches `dist/index.html`; Last-Modified Fri, 04 Dec 2026 03:52:44 GMT = 10:52:44 PM Eastern). Live `sw.js` contains `self.skipWaiting(),s.clientsClaim()` and precaches the new JS. Live `assets/Settings-u5Wb0c3C.js` contains `2026.12.03-sw` and `1.5.0` (the Settings footer / About string `HYBRD 1.5.0 · Build 2026.12.03-sw`). HTTP 200 on `/hybrd/`, `/hybrd/?invite=HYBRD-BETA-26`, `/hybrd/config.js`, `/hybrd/sw.js`, and the new JS/CSS assets.
- Release archives: `/workspace/hybrd-releases/hybrd-dist.zip`, `/workspace/hybrd-releases/hybrd-source.tar.gz`.

## 2026-12-04 — Messages / Social attach menu polish (not deployed)

- Jose asked to make the Messages attach menu cleaner and more professional (the old chip row: “Photo / Video library”, “Take photo”, “Record video”; icons flush against labels; uneven widths wrapping 2 then 1; Record video used a play-triangle icon).
- Replaced that row with an equal-width 3-column tile grid: a tinted icon well above a short label (Library, Take photo, Record video). Record video now uses the existing video-camera icon. Tiles are at least 76px tall (44px+ touch target), 8px icon/label gap, theme tokens only, hover/press/focus-visible states, and explicit aria-labels. Hidden file inputs, accept/capture attributes, detachBlob, and upload logic are unchanged.
- Social create tools use the same tiles for consistency: 2×2 on Post (Library, Take photo, From Gallery, Workout) and 3-across on Story.
- Files: `src/pages/Messages.tsx`, `src/pages/Social.tsx`, `src/styles.css`. `npm run typecheck` and `npm run build` both exit 0. Not deployed, not pushed.
- Previews in `/workspace/hybrd-previews/`: `media-messages-mobile-menu.png` (390px dark, menu open), `media-messages-mobile-menu-375.png` (375px dark check — equal 113px tiles, no wrap), `media-social-mobile.png` (390px dark). Light-theme copies: `media-messages-mobile-menu-light.png`, `media-social-mobile-light.png`.

## 2026-12-04 — Deployed attach-menu polish to GitHub Pages (12:43 AM America/New_York)
- Jose approved deploying the Messages/Social attach-menu redesign live. Fast-forward pushes (no force): `main` `221e61786d9a165d3129c1e97e28de516049ccd7`, `source` `f4f6e177e4534e7aa322e3cede1721396c0d6080`.
- Pages workflow `pages-build-deployment` run 47275854943 succeeded (status `completed`, conclusion `success`, commit `221e61786d9a165d3129c1e97e28de516049ccd7`).
- Live https://cryp2x1.github.io/hybrd/ serves `assets/index-K4Ba3Ycb.js` and `assets/index-DGqoHVZ2.css` (matches `dist/index.html`; Last-Modified Fri, 04 Dec 2026 05:42:54 GMT = 12:42:54 AM Eastern). Live `sw.js` contains `skipWaiting` and precaches the new JS/CSS. Live `assets/Settings-B3GrkxCC.js` contains `2026.12.04-ui` (Settings footer / About string `HYBRD 1.5.0 · Build 2026.12.04-ui`). HTTP 200 on `/hybrd/`, `/hybrd/?invite=HYBRD-BETA-26`, `/hybrd/config.js`, `/hybrd/sw.js`, and the new JS/CSS/Settings/Messages assets.
- Release archives: `/workspace/hybrd-releases/hybrd-dist.zip`, `/workspace/hybrd-releases/hybrd-source.tar.gz`.

## 2026-12-04 — Message reactions permission + long-press menu redesign (about 2:08 AM America/New_York)
- Jose reported a yellow toast “permission denied for table message_reactions” when reacting to a DM, and asked to move and clean up the long-press Reply / Forward / Delete for me / Report menu (it overlapped the reaction bar and showed a stray “LIKE” label). Frontend is not deployed or pushed; he will get previews first.
- **Root cause (reactions):** the app upserts into `public.message_reactions` (`kind`, `message_id`, `user_id`). PostgREST 17.1 issues `INSERT … ON CONFLICT (message_id, user_id) DO UPDATE SET kind, message_id, user_id`. `authenticated` only had `UPDATE (kind)`, so Postgres 42501’d every upsert (even a first reaction) with hint `GRANT UPDATE ON public.message_reactions TO authenticated`. This is a missing column UPDATE grant, not an RLS miss. Confirmed in postgres logs around 1:02 AM Eastern and reproduced in SQL before the migration.
- **Live DB (hybrd-beta, ref mlewgbvdwkvmajsigphz):** applied migration `message_reactions_upsert_privileges` (version `20261204065812`). Grants `UPDATE (message_id, user_id, kind)` to `authenticated` only (anon still has no privileges). Tightened INSERT/UPDATE/DELETE RLS so a user may only write their own reaction on a message they can read in a conversation where they are `active`. SELECT policy unchanged. A before-trigger already forced `user_id = auth.uid()`, locked `message_id` on update, and rejected non-members with `dm_not_member`.
- **Verification:** after the migration, a member upsert (insert then change kind, including the PostgREST SET list) succeeded; an outsider upsert was denied; original test rows were restored (zero leftover reactions on the test message). Grants now: authenticated SELECT/INSERT/DELETE plus UPDATE on `kind`, `message_id`, `user_id`. `get_advisors` security reported only pre-existing project lints, nothing new on `message_reactions`.
- Repo copy: `supabase/migrations/20261204065812_message_reactions_upsert_privileges.sql`. The same grant and write policies were synced in `supabase/schema.sql`.
- **Menu UI:** long-press now uses a dimmed backdrop (selected bubble stays bright), reaction bar just above the bubble and action menu just below, left-aligned for received / right-aligned for sent, clamped to the chat band (header/composer). The thread gains temporary scroll padding so the last messages can sit high enough. Tall videos get a compact bar-near-top / menu-near-bottom layout. Destructive actions (Delete for me, Report, Unsend) sit in a separated red group. Equal 44px rows, icons right-aligned, fade/scale-in with `prefers-reduced-motion` respected. Backdrop or Escape closes. Emoji name tips (the “LIKE” label) are hidden on touch (`hover: none`) and the bar no longer auto-focuses on iOS. Existing actions are unchanged.
- Files: `src/components/Messages.tsx`, `src/components/Reactions.tsx`, `src/pages/Messages.tsx`, `src/styles.css`, `supabase/schema.sql`, `supabase/migrations/20261204065812_message_reactions_upsert_privileges.sql`. `npm run typecheck` and `npm run build` both exit 0. Not deployed, not pushed.
- Previews in `/workspace/hybrd-previews/` (390px, dark): `msg-menu-received.png`, `msg-menu-sent.png`, `msg-menu-video.png`.

## 2026-12-04 — Deployed message-menu redesign to GitHub Pages (2:31 AM America/New_York)
- Jose approved deploying the Messages long-press menu redesign live. Fast-forward pushes (no force): `main` `c39a082b1b0bc826631c1a7f2eb634b327382441`, `source` `d804b5f50b2dea52dea83bd736d57da1dbdbd07e`.
- Pages workflow `pages-build-deployment` run 47289885847 succeeded (status `completed`, conclusion `success`, commit `c39a082b1b0bc826631c1a7f2eb634b327382441`).
- Live https://cryp2x1.github.io/hybrd/ serves `assets/index-Cxv_MbBY.js` and `assets/index-BUS_JR8o.css` (matches `dist/index.html`; Last-Modified Fri, 04 Dec 2026 07:31:46 GMT = 2:31:46 AM Eastern). Live `sw.js` contains `skipWaiting`/`clientsClaim` and precaches the new JS/CSS. Live `assets/Settings-CHDh6a19.js` contains `2026.12.04-menu` (Settings footer / About string `HYBRD 1.5.0 · Build 2026.12.04-menu`). HTTP 200 on `/hybrd/`, `/hybrd/?invite=HYBRD-BETA-26`, `/hybrd/config.js`, `/hybrd/sw.js`, and the new JS/CSS/Settings/Messages assets.
- Release archives: `/workspace/hybrd-releases/hybrd-dist.zip`, `/workspace/hybrd-releases/hybrd-source.tar.gz`.
- The `message_reactions` grant/RLS migration was already live on hybrd-beta from earlier this morning; this deploy is the menu UI plus the Settings build label.

## 2026-12-04 — Messages: owner-approved downloads, download notices, best-effort screenshot notices (not deployed, migration NOT applied) (~3:50 AM America/New_York)
- Request (Jose, t31u): download photos, videos and training plans from chats; the owner decides YES/NO; the owner is told when someone downloads; tell the chat when someone screenshots it. Jose was told phone screenshots can't be detected by a web app.
- **Training plans**: HYBRD Coach plans can't be sent in DMs yet. The shareable "plan-like" item in chats is the shared workout card (`kind: 'workout'`). Downloads cover image, video and workout; a workout is saved as a 1080×1350 dark PNG card (`renderWorkoutPng`), so it lands in Photos.
- **Flow**: long-press menu (and the photo viewer) → *Request download* on someone else's item / *Download* on my own (no approval). Server writes a `dl_request` system line → owner sees an inline card "Maya wants to download your workout" with Deny / Allow (44px). Requester sees Pending → Allowed + Download, or Denied. Owner can Revoke / Allow instead later. Saving goes through a sheet (prepare file first, then a tap → iOS `navigator.share({files})` → Save to Photos; else anchor download). After saving, `dm_download_done` writes "X downloaded your photo" (max one line per item per 10 min). Requester gets an in-app banner when the owner decides (realtime on `dm_download_requests`).
- **Screenshots**: desktop shortcuts only (PrintScreen keyup, ⌘⇧3/4/5, Win+Shift+S where the browser sees them) → `dm_screenshot_notice` → "X took a screenshot of the chat" (throttled 30 s, 20/h). Chat details note: "Screenshot alerts work on computers only for now… Screenshots aren't blocked."
- **Settings › Messages & calls › Download requests**: Ask me each time (default) / Always allow / Never allow (`dm_settings.download_policy`).
- **DB** — `supabase/migrations/20261204083637_dm_download_requests.sql` (synced into `supabase/schema.sql`; `dm_inbox()` updated in place): table `dm_download_requests` (RLS: SELECT only, requester or owner AND `dm_is_participant`), RPCs `dm_download_request|decide|grant|done`, `dm_screenshot_notice` (SECURITY DEFINER, `auth.uid()` checks, EXECUTE to authenticated only), internal `dm_download_policy`, trigger `messages_system_guard` (download/screenshot lines can't be edited or unsent), unread counts these notices for the owner / others, realtime publication. `grant update (who_can_message, read_receipts, show_activity, download_policy)` so the settings upsert's SET list is fully covered. No anon grants.
- **Rollback test on live** (execute_sql, BEGIN … ROLLBACK, 41/41 pass): grants/RLS, member request → pending + one system line, no duplicates, requester can't decide/grant/done early, direct INSERT/UPDATE denied, system lines can't be unsent, non-member (random signed-in uid) sees 0 rows and every RPC refuses, owner sees row + unread, allow → grant returns path, done x2 → 1 line + count 2, screenshot throttle, PostgREST-shaped upsert with download_policy works, Never → auto-denied (no line), denied stays denied for 24 h, Always → auto-allowed (workout JSON), revoke → grant refused, anon denied on table + RPC. Verified afterwards nothing persisted (table/function absent, test messages absent). Script: `/workspace/hybrd-work/gen_dl_test.py` → `dl_rollback_test.sql` (kept out of the repo: contains real user ids).
- **Before the migration is applied** the live app hides the feature: `downloads()` returns null on missing-table errors, settings fall back without `download_policy`, screenshot listener only runs when downloads are available, realtime channel for downloads opens only after the table answers.
- **Honest limits**: viewing in a chat still loads the media (storage policy unchanged), so screenshots / screen recordings / long-press save in the browser can't be stopped; Forward still copies media to other chats (not gated by approval — consider later); "shared" via the iOS share sheet counts as downloaded; phone screenshots are not detected; macOS usually swallows ⌘⇧3/4/5 before the page sees them.
- Files: `src/components/Downloads.tsx` (new), `src/lib/dmDownload.ts` (new), `src/lib/messages.ts`, `messagesApi.ts`, `messagesDemo.ts` (seeded Maya request + demo life), `messagesStore.tsx`, `messagesSupabase.ts`, `src/pages/Messages.tsx`, `src/pages/Settings.tsx` (Build `2026.12.04-dl`), `src/styles.css`, `tools/test-messages.ts` (+17 checks, all pass), migration + `supabase/schema.sql`.
- Previews (390px dark): `/workspace/hybrd-previews/dl-request-owner.png`, `dl-requester-pending.png`, `dl-allowed.png`, `dl-notice.png`, `dl-settings.png` (+ `dl-menu.png`, `dl-sheet.png`, `dl-chat-details.png`); script `shoot-downloads.mjs` (all checks pass). `npm run typecheck` + `npm run build` clean.
- Not pushed, not deployed, migration not applied — waiting for Jose's approval. Deploy order when approved: apply the migration first, then push the build.

## 2026-12-04 — Forwarding someone else’s photo, video or workout follows the owner’s download policy (not deployed)

- Jose chose to make Forward need approval too (same `download_policy`: Ask / Always / Never), then see previews. Work done ~4:21 AM Eastern (America/New_York). **Not deployed, not pushed, migration not applied.**
- Design: forwarding your own media or plain text is unchanged. Someone else’s photo, video or workout card follows the owner’s setting:
  - Always allow: the Forward sheet opens right away; a “Maya forwarded your photo” line is written in the original chat (throttled to one line per 10 minutes).
  - Never allow: blocked with a clear message (“Maya doesn’t allow forwards of this photo.”). The insert path is refused too (`dm_fwd_denied`).
  - Ask me each time: reuses the request / Allow / Deny card, now with a `purpose` column (`download` | `forward`). The card says “wants to forward your photo”. Once allowed, the requester gets a Forward button; after they send it, the owner is notified.
- Server (same unapplied migration `supabase/migrations/20261204083637_dm_download_requests.sql` + `supabase/schema.sql`):
  - `dm_download_requests.purpose` (`download` | `forward`); unique is `(message_id, requester_id, purpose)` so a person can request both; `forwarded_at` / `forward_count`.
  - `dm_download_request(p_message, p_purpose default 'download')` (old one-arg function is dropped).
  - `messages.forward_of` names the original. `messages_before_insert` calls `dm_assert_can_forward` for forwarded image/video/workout (own items pass; Always passes; Ask needs an allowed request; Never / missing origin are refused). `messages_after_insert` calls `dm_record_forward` to bump the count and write the `forwarded` system line in the *original* chat. `messages_before_update` freezes `forward_of`.
  - Inbox unread includes `forwarded` for the owner, same as `downloaded`. System guard also blocks unsending those lines.
  - Live client only sends `forward_of` when forwarding a downloadable item, so existing production (without the column) keeps sending normal messages.
- UI: long-press Forward becomes Request forward / Forward requested / Forward not allowed as appropriate. Settings + chat details copy now mention downloads *and* forwards. Build stamp `2026.12.04-fwd`.
- Demo seed: Maya’s pending forward of my workout (`fw-seed-1`), plus a denied forward of her Hill loop photo so the blocked state is visible. Demo `forward()` / `send()` enforce the same rules as the server.
- Tests:
  - `npm run typecheck` clean; `npm run build` clean; `tools/test-messages.ts` all pass (new forward cases: own workout + text stay open, Never blocks, Ask requires allow, Always notifies, independent of a download request, 10-minute notice throttle, notification text).
  - BEGIN…ROLLBACK suite against hybrd-beta (`mlewgbvdwkvmajsigphz`): **58/58 passed**, including 13 new forward cases (insert without approval → `dm_fwd_not_allowed`; missing `forward_of` → `dm_fwd_origin`; download + forward rows coexist; grant refused on a forward request; allow then copy succeeds + one notice / count 2; own photo and plain text stay open; Never → `dm_fwd_denied`; Always forwards a workout with no prior request and notifies). Transaction rolled back; live schema unchanged.
- Previews (390px dark): `/workspace/hybrd-previews/fwd-request-owner.png` (Maya wants to forward your workout), `fwd-blocked.png` (toast: Maya doesn’t allow forwards of this photo), `fwd-allowed.png` (Allowed + Forward on Ana’s workout). Script `shoot-forwards.mjs`, all checks passed.
- Honest limit unchanged: viewing still loads the file, so this gates HYBRD’s Forward button and the official insert path, not screenshots or a re-upload presented as a new message.
- Deploy order when Jose approves: apply this same migration first, then push the build.

## 2026-12-04 — Deployed owner-approved downloads + forwards to GitHub Pages (4:29 AM America/New_York)

- Jose approved (“deploy downloads + forward approvals live now”). Migration applied first, then the frontend.
- **Migration** `dm_download_requests` (`supabase/migrations/20261204083637_dm_download_requests.sql`) applied to live hybrd-beta (`mlewgbvdwkvmajsigphz`) via `apply_migration`. Success.
  - Verified live: `dm_download_requests` exists with RLS and policy `dm_download_requests_select_party`; columns include `purpose`, `forwarded_at`, `forward_count`; `messages.forward_of` and `dm_settings.download_policy` exist; table is on `supabase_realtime`.
  - Grants: anon has no table or RPC access. Authenticated can SELECT the table only (no INSERT/UPDATE/DELETE) and can execute `dm_download_request(uuid, text)`, `dm_download_decide`, `dm_download_grant`, `dm_download_done`, `dm_screenshot_notice`, `dm_inbox`. Internal helpers `dm_download_policy`, `dm_assert_can_forward`, `dm_record_forward`, and `messages_system_guard` are revoked from both anon and authenticated.
  - BEGIN…ROLLBACK smoke (12/12 passed, rolled back): grants/RLS, owner cannot request their own item, download and forward requests coexist, forward before Allow is `dm_fwd_not_allowed`, plain text still forwards, Allow then copy writes a `forwarded` notice, anon SELECT is permission denied.
  - Security advisors: no new issues on this table (RLS is on, with a policy; anon cannot execute the new RPCs). The new client RPCs appear in the existing “signed-in users can execute SECURITY DEFINER functions” lint, which is intentional and matches the other `dm_*` RPCs. Pre-existing warnings are unchanged (`social_bans` RLS with no policy, leaked-password protection off, mutable `search_path` on five older functions, and older helpers still executable by `anon`).
- **Frontend deploy** (fast-forward only, no force, no PR):
  - `main` `95002305dd42b926f64c74a78ef379e43af0dc1d` (parent `c39a082b1b0bc826631c1a7f2eb634b327382441`).
  - `source` `815b46a4d0892873995f1216c754ce76f3ea18f6` (parent `7caf3c6`).
  - Build label `2026.12.04-fwd`. `npm run build` clean.
- Pages workflow `pages-build-deployment` run [47306925519](https://github.com/Cryp2X1/hybrd/actions/runs/47306925519) succeeded (status `completed`, conclusion `success`, commit `95002305dd42b926f64c74a78ef379e43af0dc1d`, created 4:29:03 AM EST, finished 4:29:36 AM EST).
- Live https://cryp2x1.github.io/hybrd/ serves `assets/index-CC5fw1du.js` and `assets/index-DXHs2tpK.css` (matches `dist/index.html`; Last-Modified Fri, 04 Dec 2026 09:29:24 GMT = 4:29:24 AM Eastern). `sw.js` precaches those hashes plus `Messages-7cmRL6GJ.js` and `Settings-C-x6yamy.js`. HTTP 200 on `/hybrd/`, `/hybrd/?invite=HYBRD-BETA-26`, `/hybrd/sw.js`, `/hybrd/config.js`, and the new JS/CSS/Messages/Settings assets.
- Release archives: `/workspace/hybrd-releases/hybrd-dist.zip`, `/workspace/hybrd-releases/hybrd-source.tar.gz`.

## Calls: iPhone can't hear/see the other person (HB-8, 4 Dec 2026, Build 2026.12.04-call) — NOT deployed yet
Report (Jose): on a video call from his iPhone to Young (Android), Young sees and hears him, but his iPhone shows/plays nothing.
- **Root cause (reproduced):** offer glare + WebKit rollback. Both peers `addTrack` on creation, so both fired `negotiationneeded` and both sent an offer. Perfect negotiation made the *polite* peer (`isPolite = me > other`) roll back its own offer (implicitly, inside `setRemoteDescription`). In WebKit the remote receiver tracks then stay `muted` forever even though RTP arrives and frames decode, so the `<audio>`/`<video>` elements sit at readyState 0 → no sound, no picture. Chrome/Android handles the same rollback fine, hence one-way.
  - Jose = `jm.fit` `cc2731e6-…`, Young = `young` `63351842-…` → `'cc…' > '63…'`, so **Jose's iPhone is always the polite side**, whoever calls (live `calls` rows read-only, nothing changed).
  - Evidence: `tools/test-calls-xbrowser.mjs` (new) runs the real engine in Playwright WebKit (the iPhone side) and Chrome (Android) with fake devices, HTTP signaling relay, local coturn over TCP. With the old engine (`/workspace/hybrd-work/xbrowser-before-fix.txt`): "iOS impolite" passes; "iOS polite" FAILS — WebKit remote stream `["audio:live:muted","video:live:muted"]`, `<audio>` readyState 0, while inbound audio 443 pkts / video 175 frames decoded. Android side fine in both.
  - Not ICE/TURN: both sides reached `connected` and Android received iOS media, so the path worked both ways.
  - Not codecs: no SDP munging anywhere; frames decoded on WebKit (VP8/H264 default negotiation).
- **Fixes:**
  - `src/lib/callEngine.ts`: the FIRST offer only comes from the impolite peer; the polite peer waits and answers (fallback: offers itself after `FIRST_OFFER_WAIT_MS` = 4 s if nothing arrived, e.g. an older client). Later collisions (ICE restarts) use an **explicit** `setLocalDescription({type:'rollback'})`. Stray answers in the wrong state are ignored. Remote track `mute/unmute/ended` + `iceconnectionstatechange` re-emit. New `PeerView.diag` (connection/ice/signaling state, polite, negotiated, offers, rollbacks, selected pair host/srflx/prflx/relay + protocol, remote track states, in/out packets, frames decoded).
  - `src/lib/callPlayback.ts` (new): remote media attach for iOS — `<video>` gets playsinline + webkit-playsinline + autoplay + muted and only the video track; `<audio>` is never muted and gets only the audio track; srcObject reassigned only when the track set changes; `play()` re-called after track changes, `unmute`, `loadedmetadata`/`canplay`, system `pause`, page visible again, and a 2 s watchdog; `NotAllowedError` or "still paused" → state `blocked`.
  - `src/components/Call.tsx`: `RemoteVideo` + `PeerAudio` use it (local self-view stays muted: no echo). `PlaybackGate` = "Tap to turn on sound and video" (full card on the call screen, compact in the minimized call bar), calls `play()` synchronously in the tap; any tap anywhere also un-blocks. `CallDebugPanel` behind `?calldebug=1` (sticky per tab via sessionStorage, `?calldebug=0` off).
  - `src/lib/callDiag.ts` (new): `[call]` console lines + 120-line ring buffer for the panel. `callsSupabase.ts` logs through it.
  - `src/styles.css`: `.call-resume*`, `.call-debug*`. `Settings.tsx`: `APP_BUILD = '2026.12.04-call'`.
- **TURN:** still none (`turnFunction`/`turnUrls` empty in `public/config.js`; free Google/Cloudflare STUN only). Not the cause of this bug, but some cellular/strict-NAT pairs will fail without one. Plug-in points already exist: `turnFunction: 'supabase'` + Edge Function secrets (SETUP §13.4, Cloudflare Realtime TURN or Metered or coturn), or static `turnUrls/turnUsername/turnCredential` for quick tests (public). Free options need Jose to create the account himself (Cloudflare TURN free tier; Metered "Open Relay" free tier). Nothing signed up.
- **Tests:** `npm run typecheck` 0; `npm run build` 0 (JS `index-eTp-nY32.js`, CSS `index-C8chkB1E.css`); `tools/test-calls.ts` 98/98; `tools/test-calls-webrtc.mjs` all pass (needs coturn, now installed on the box); `tools/test-calls-xbrowser.mjs` 28/28 (both politeness orders + forced glare via simultaneous ICE restart). Run: `XB_PLAYWRIGHT=/workspace/hybrd-calltest/node_modules/playwright/index.mjs node tools/test-calls-xbrowser.mjs` (Playwright + WebKit installed in `/workspace/hybrd-calltest`, outside the repo). Limits: headless Linux WebKit can't paint any camera video (not even its own), so on the WebKit side video is verified as live+unmuted track, frames decoded and element attached/not paused; real iPhone AVFoundation not tested.
- **Previews:** `/workspace/hybrd-previews/call-tap-to-resume.png`, `call-tap-to-resume-debug.png`, `call-debug-panel.png` (`tools/shoot-call-fix.mjs`, demo build with Supabase blanked in a /tmp copy of dist; the iOS refusal is simulated).
- **Deploy notes:** no DB migration. Jose's iPhone must be on the new build (it's the polite side). An old cached polite client + new impolite client still glares (old implicit rollback) until the phone updates. After deploy: close/reopen twice, Settings shows Build 2026.12.04-call; if it still fails, open `https://cryp2x1.github.io/hybrd/?calldebug=1` once and screenshot the panel during a call.

## 2026-12-04 — Deployed iOS video-call fix to GitHub Pages (10:04 AM America/New_York)

- Jose approved (“deploy the iOS video call fix (Build 2026.12.04-call) live to Cryp2X1/hybrd now”). No database change.
- **Frontend deploy** (fast-forward only, no force, no PR):
  - `main` `007991aff37907420216bc4899786f89c7e35c21` (parent `95002305dd42b926f64c74a78ef379e43af0dc1d`).
  - `source` `7c550f6c0117316ee7a785388f9d931b041faed6` (parent `413187b17c8cfdacc3ef3dd161ca272165eca168`), plus a follow-up commit on `source` that records these deploy SHAs.
  - Build label `2026.12.04-call`. `npm run build` clean.
- Pages workflow `pages-build-deployment` run [47360699499](https://github.com/Cryp2X1/hybrd/actions/runs/47360699499) succeeded (status `completed`, conclusion `success`, commit `007991aff37907420216bc4899786f89c7e35c21`, created 10:04:13 AM EST, finished 10:04:41 AM EST).
- Live https://cryp2x1.github.io/hybrd/ serves `assets/index-eTp-nY32.js` and `assets/index-C8chkB1E.css` (matches `dist/index.html`; SHA-256 prefixes and file bytes match the local dist; Last-Modified Fri, 04 Dec 2026 15:04:34 GMT = 10:04:34 AM Eastern). Settings chunk `assets/Settings-DvjQ636M.js` contains `2026.12.04-call` and not the previous `-fwd` stamp. HTTP 200 on `/hybrd/`, `/hybrd/?invite=HYBRD-BETA-26`, `/hybrd/?calldebug=1`, `/hybrd/sw.js`, `/hybrd/config.js`, the new JS/CSS/Settings/Messages assets, and every other `/hybrd/assets/*` and icon referenced from `index.html`.
- Release archives: `/workspace/hybrd-releases/hybrd-dist.zip`, `/workspace/hybrd-releases/hybrd-source.tar.gz`.
- After this is live, phones still on the old service worker need a one-time refresh: fully close and reopen the app twice, then confirm Settings shows **Build 2026.12.04-call**. Jose’s iPhone is the polite peer vs Young, so it must be on this build for the offer-glare fix to take effect. If a call still fails, open https://cryp2x1.github.io/hybrd/?calldebug=1 once and screenshot the panel during the call.

## HB-8 — Android attach menu opens the system Photo Picker (2026.12.04-and)

Jose’s iPhone showed the in-app Library / Take photo / Record video tiles. His wife’s Samsung (Chrome) did not: tapping the image button opened the Android system Photo Picker (Photos / Collections, photos and videos) immediately. Not live; no deploy or push.

### Root cause (current build, not only a stale SW)

There was **no platform/UA branch** that hid the tiles on Android, and the image button was not a `<label>` for a file input. The old pre-menu composer did call `fileRef.current.click()` on that button (that would produce the same Photo Picker if a phone is still on a pre-tile-menu SW). On the current build the failure was a **ghost click**:

1. The image button opened the tile menu on `pointerdown` (or the menu mounted before the tap’s `click`).
2. `.dm-attmenu` used the shared `up` keyframes (`translateY(40px)` → 0). For ~160ms the Library tile (left column, `accept="image/*,video/*"`, no `capture`) is slid down over the image button.
3. Chrome Android delivers the same tap’s `click` to the Library tile, which calls `fileRef.click()`. The system Photo Picker covers the menu, so it looks like the feature is missing.
4. Confirmed in Playwright (Galaxy S9+ / Pixel 7): `elementsFromPoint` on the button did not include a file input, but a patched `input.click` stack was `dm-opt-library`’s `onClick`. iPhone Safari typically fires `click` after the animation or does not retarget, which is why Jose saw the menu.

A phone still on a pre-`2026.12.03-sw` / pre-tile-menu service worker would also open the picker directly and would never get the tiles until the SW updates, so a version self-heal was added as well.

### Fixes (not deployed)

- `src/pages/Messages.tsx`: open the menu on `click` (blur the textarea on `pointerdown` so the keyboard does not swallow the tap). File inputs moved out of `.dm-compose` into `.dm-file-inputs` (`display: none !important; pointer-events: none`). Menu tiles stay `pointer-events: none` for 280ms (`is-armed`) so a late click cannot hit Library. Outside tap / Escape still closes the menu.
- `src/styles.css`: attach menu uses `att-fade` (opacity only, no `translateY`).
- PWA self-heal: `src/lib/version.ts` holds `APP_VERSION` / `APP_BUILD` (`2026.12.04-and`). `tools/postbuild.mjs` writes `dist/version.json` (`{ version, build, builtAt }`). Not precached (`globIgnores` includes `version.json`). `src/lib/pwa.tsx` fetches it with `cache: 'no-store'` on load, focus, and visibility (prod only). If `build !== APP_BUILD`, `registration.update()` + `SKIP_WAITING` + reload; if still stale after one reload, unregister SWs, clear Cache Storage, reload once more; a third mismatch only shows the “Update ready” banner (sessionStorage guards, 10s reload guard kept). Settings re-exports the constants.
- `npm run typecheck` and `npm run build` clean.

### Tests

`node tools/verify-android-attach.mjs` against `node tools/serve.mjs` on :4173, Playwright Chromium + device descriptors (`hasTouch`, `isMobile`):

- Pixel 7, Galaxy S9+, iPhone 13: image button opens the tile menu and does **not** open a file chooser (`choosers=0`). Library / Take photo / Record video tiles trigger `dm-lib-input` (`image/*,video/*,.mov,…`, no capture), `dm-cam-input` (`image/*` + `capture=environment`), `dm-rec-input` (`video/*` + `capture=environment`). **FAILS: 0**.
- Real Playwright WebKit `newPage()` hung on this box (plain and iPhone contexts), so iPhone parity used Chromium + `devices['iPhone 13']`.

Preview (Galaxy S9+, menu open): `/workspace/hybrd-previews/android-attach-menu.png`.

## 2026-12-04 — Deployed Android attach-menu fix to GitHub Pages (7:53 PM America/New_York)

- Jose approved (“Deploy live now” for Build 2026.12.04-and, Android attach menu fix + version.json self-heal). No database change.
- **Frontend deploy** (fast-forward only, no force, no PR):
  - `main` `4be28bd55316417f68e14a756638f2eb2d4d014b` (parent `007991aff37907420216bc4899786f89c7e35c21`).
  - `source` `ad39449d2528f47c9febd1bc4dae150eab5acc8a` (parent `e48093a98b0fc97166b6da374e40136c972b440a`), plus a follow-up commit on `source` that records these deploy SHAs.
  - Build label `2026.12.04-and`. `npm run build` clean. `dist/version.json` is `{ "version": "1.5.0", "build": "2026.12.04-and", "builtAt": "2026-12-05T00:51:55.555Z" }` and is not precached in `sw.js`.
- Pages workflow `pages-build-deployment` run [47457607842](https://github.com/Cryp2X1/hybrd/actions/runs/47457607842) succeeded (status `completed`, conclusion `success`, commit `4be28bd55316417f68e14a756638f2eb2d4d014b`, created 7:53:25 PM EST, finished 7:53:50 PM EST).
- Live https://cryp2x1.github.io/hybrd/ serves `assets/index-CwAPb1dj.js` and `assets/index-DaWhcpI4.css` (matches `dist/index.html`; SHA-256 prefixes and file bytes match the local dist; Last-Modified Sat, 05 Dec 2026 00:53:45 GMT = 7:53:45 PM Eastern). The build stamp `2026.12.04-and` is in the main JS chunk (`index-CwAPb1dj.js`; `APP_BUILD` now lives in `src/lib/version.ts`). `https://cryp2x1.github.io/hybrd/version.json` returns HTTP 200 with `build` `2026.12.04-and`. HTTP 200 on `/hybrd/`, `/hybrd/?invite=HYBRD-BETA-26`, `/hybrd/?calldebug=1`, `/hybrd/sw.js`, `/hybrd/config.js`, `/hybrd/version.json`, the new JS/CSS/Settings/Messages assets, every other `/hybrd/assets/*` and icon referenced from `index.html`, and the checked routes (`/hybrd/messages`, `/hybrd/messages/chat`, `/hybrd/sign-in`, `/hybrd/sign-up`, `/hybrd/forgot`, `/hybrd/settings`, `/hybrd/settings/about`, `/hybrd/social`, `/hybrd/legal`, `/hybrd/legal/terms`, `/hybrd/legal/privacy`, `/hybrd/legal/health-data`, `/hybrd/legal/disclaimer`, `/hybrd/train`, `/hybrd/record`, `/hybrd/fuel`, `/hybrd/mind`, `/hybrd/me`, `/hybrd/progress`, `/hybrd/coach`).
- Release archives: `/workspace/hybrd-releases/hybrd-dist.zip`, `/workspace/hybrd-releases/hybrd-source.tar.gz`.
- After this is live, phones still on the old service worker need a one-time refresh: fully close and reopen the app twice (the new `version.json` self-heal should also reload a stale tab once it is running this build). Settings should show **Build 2026.12.04-and**. Then Young can tap the image button in Messages and should see Library / Take photo / Record video, not the system Photo Picker.

## 2026-12-05 — Build 2026.12.05-audio: echo / bad-audio hardening for video calls (NOT deployed)
Report from Jose: echo and bad audio on app video calls (iPhone Safari/PWA <-> wife's Samsung/Chrome).
**Audit result:** no app-side bug that doubles or echoes sound was found. Already correct before this build: mic opened with echoCancellation/noiseSuppression/autoGainControl; self view muted; remote `<video>` muted and exactly one unmuted `<audio>` per person; tracks added once per peer connection (renegotiation only uses replaceTrack). Most likely cause of what Jose hears: the two phones are in the same room (speaker -> other phone's mic -> back), which no software can cancel.
**Changed (hardening, mostly precautionary):**
- `src/lib/callMedia.ts`: mic constraints now `ideal` true for EC/NS/AGC + `channelCount: 1`; `tuneMic()` sets `contentHint='speech'` and re-applies constraints if the browser reports EC/NS/AGC off; `describeMic()`; logs `mic: …` to the call log.
- `src/lib/callSdp.ts` (new): `tuneOpus()` — Opus fmtp `useinbandfec=1; stereo=0; sprop-stereo=0; maxplaybackrate=48000; maxaveragebitrate=32000` (minptime kept; usedtx deliberately NOT set). `opusFmtp()` for tests/debug.
- `src/lib/callEngine.ts`: `setLocalTuned()` creates the offer/answer, applies `tuneOpus`, sets it — only in the normal signaling state, falls back to the old implicit `setLocalDescription()` on any doubt, so perfect-negotiation/glare handling is unchanged. Opus first via `setCodecPreferences`; audio sender `priority`/`networkPriority` = high on connect.
- `src/lib/callPlayback.ts`: guard so only one audio element can own a person's voice; `playingAudioCount()` / `audioHandleCount()`.
- `src/components/Call.tsx`: `PeerAudio` hoisted from CallScreen/CallBar to CallLayer (one element per person that survives minimize/restore, was re-created each time); self view is built from video tracks only; one-time dismissible "Hearing an echo? Use headphones…" tip (sessionStorage `hybrd:echo-tip`, auto-hides after 14 s); `?calldebug=1` shows "my mic: … · voices playing: N of M audio elements".
- `src/styles.css`: `.call-echo-tip`. `src/lib/version.ts`: APP_BUILD `2026.12.05-audio`.
**Tests:** `tools/test-calls.ts` +9 tuneOpus checks (107 pass); `tools/test-calls-xbrowser.mjs` now uses the app's mic constraints and checks Opus fmtp both ways, one audio sender/receiver, exactly one playing audio element, mic never on an unmuted element, priority high — WebKit(iOS role) <-> Chrome(Android role), impolite+polite, with forced glare: ALL PASSED (74 ok). `tools/test-calls-webrtc.mjs` ALL PASSED. New `tools/shoot-call-audio.mjs` (demo build on :4181) -> /workspace/hybrd-previews/call-echo-tip.png, call-debug-audio.png.
**Limits:** same-room feedback is physics; Playwright WebKit is not real iOS Safari (it reports echoCancellation but not noise/AGC); iOS speaker/earpiece routing can't be tested headless (the app only offers the output picker where the browser supports it); no TURN server configured (turnFunction/turnUrls empty), so strict-NAT/cellular pairs can fail to connect; the duplicate-element guard has no automated test that forces a duplicate.


## 2026-12-05 — Deployed call audio hardening to GitHub Pages (9:38 PM America/New_York)

- Jose approved (“Deploy live now” for Build 2026.12.05-audio, call audio hardening plus the echo tip). No database change.
- **Frontend deploy** (fast-forward only, no force, no PR):
  - `main` `5bb9c79d33d53315594c87ab7cda3572c33d0fe7` (parent `4be28bd55316417f68e14a756638f2eb2d4d014b`).
  - `source` `5b86cdc9aa7edb41368842c214be87387f3e0b87` (parent `8ab09011d0378e38a15f64c9070b45409524afac`), plus a follow-up commit on `source` that records these deploy SHAs.
  - Build label `2026.12.05-audio`. `npm run build` clean. `dist/version.json` is `{ "version": "1.5.0", "build": "2026.12.05-audio", "builtAt": "2026-12-06T02:37:38.442Z" }` and is not precached in `sw.js`.
- Pages workflow `pages-build-deployment` run [47599241207](https://github.com/Cryp2X1/hybrd/actions/runs/47599241207) succeeded (status `completed`, conclusion `success`, commit `5bb9c79d33d53315594c87ab7cda3572c33d0fe7`, created 9:38:13 PM EST, finished 9:38:38 PM EST).
- Live https://cryp2x1.github.io/hybrd/ serves `assets/index-DamkBU_P.js` and `assets/index-Dp42aukS.css` (matches `dist/index.html`; SHA-256 prefixes and file bytes match the local dist; Last-Modified Sun, 06 Dec 2026 02:38:32 GMT = 9:38:32 PM Eastern). The build stamp `2026.12.05-audio` is in the main JS chunk (`index-DamkBU_P.js`). `https://cryp2x1.github.io/hybrd/version.json` returns HTTP 200 with `build` `2026.12.05-audio`. HTTP 200 on `/hybrd/`, `/hybrd/?invite=HYBRD-BETA-26`, `/hybrd/?calldebug=1`, `/hybrd/sw.js`, `/hybrd/config.js`, `/hybrd/version.json`, `/hybrd/manifest.webmanifest`, `/hybrd/icons/icon.svg`, `/hybrd/icons/apple-touch-icon.png`, the new JS/CSS/Settings/Messages assets, every other `/hybrd/assets/*` referenced from `index.html`, and the checked routes (`/hybrd/messages`, `/hybrd/messages/chat`, `/hybrd/sign-in`, `/hybrd/sign-up`, `/hybrd/forgot`, `/hybrd/settings`, `/hybrd/settings/about`, `/hybrd/social`, `/hybrd/legal`, `/hybrd/legal/terms`, `/hybrd/legal/privacy`, `/hybrd/legal/health-data`, `/hybrd/legal/disclaimer`, `/hybrd/train`, `/hybrd/record`, `/hybrd/fuel`, `/hybrd/mind`, `/hybrd/me`, `/hybrd/progress`, `/hybrd/coach`).
- Release archives: `/workspace/hybrd-releases/hybrd-dist.zip`, `/workspace/hybrd-releases/hybrd-source.tar.gz`.
- After this is live, phones still on the old service worker need a one-time refresh: fully close and reopen the app twice (the `version.json` self-heal should also reload a stale tab once it is running the previous build). Settings should show **Build 2026.12.05-audio**. Then, if Jose and Young still hear echo, use headphones or move to different rooms — two phones in the same room will still feed back.


## 2026-12-09 — Build 2026.12.09-authbg: looping video background on the signed-out screens (NOT deployed)
Jose asked for a related looping video as the log-in page background.
**Clip:** made with GenerateVideo. Step 1 text-to-video 9:16 8s 720p: a silhouetted athlete pushing a heavy sled in a dark gym, cool blue-teal light with a little amber window glow, slow drift, no text or logos. Step 2 image-to-video using frame 0 as both first and last frame (a true loop request); the last frame matched the first (SSIM 0.90 raw). Then a 0.5 s crossfade of the tail into the head in ffmpeg (seam SSIM 0.95 vs 0.98 between neighbouring frames, so no visible jump). Final: 720x1280, 24 fps, 7.5 s, H.264 High yuv420p, +faststart, no audio, CRF 22, 840,546 bytes. Poster = first frame JPG 540 px wide (8,250 bytes). A WebM (VP9, ~99 KB) was also made but is NOT used in the app (kept only at /workspace/hybrd-previews/auth-bg.webm) to keep one tested path on iOS. Working files: /workspace/auth-bg-work/ (t2v.mp4, loop.mp4, frames, auth-bg.webm).
**App changes:** public/media/auth-bg.mp4, public/media/auth-bg-poster.jpg; new src/components/AuthBackdrop.tsx (decorative, aria-hidden; <video autoplay muted loop playsinline preload="metadata" poster> with muted/playsinline also set as real DOM attributes + play() retry; poster-only for prefers-reduced-motion (live-updating) and Save-Data, where the mp4 is never requested; video removed on error, poster stays; clip fades in only once it is actually playing, so iOS Low Power Mode, which blocks autoplay, just shows the poster); src/pages/Auth.tsx renders it only in the full-screen signed-out layout (sign-in, sign-up, forgot, reset); src/styles.css (.auth-bg*, fixed full-bleed, object-fit cover, always-dark gradient shade, card slightly see-through with blur via @supports); vite.config.ts globIgnores += 'media/**' (the mp4 was never matched by globPatterns anyway; precache still 158 entries, no media in sw.js); src/lib/version.ts APP_BUILD 2026.12.09-authbg; tools/serve.mjs now serves mp4/jpg/webp types and byte ranges (like GitHub Pages) so video can be previewed locally; new tools/shoot-authbg.mjs (checks + screenshots + recording).
**Checks:** npm run typecheck clean; npm run build clean; tools/shoot-authbg.mjs ALL PASSED on iPhone, Android and desktop viewports (playing, muted+playsinline in DOM, loop wraps, reduced motion and Save-Data poster-only, load failure hides the video). All tools/test-*.ts pass except 3 that ALSO fail on the untouched 2026.12.05-audio CSS (pre-existing, not from this change): test-legal ("legal block uses theme tokens only"), test-safety ("safety CSS uses theme tokens"), test-share ("App: /a opens without onboarding", 62/63).
**Process note:** node_modules was missing on the box, so npm ci was run. While editing, styles.css was briefly overwritten with a truncated read; it was restored byte-for-byte from the deployed hybrd-source.tar.gz (verified identical) and the changes re-applied.
**Limits:** headless Chrome, not real iOS Safari or Samsung Chrome. Desktop crops a portrait clip with cover, so it is softer at 1440 px wide under the dark shade. The mp4 is not cached offline (needs network; poster is shown otherwise).
Previews in /workspace/hybrd-previews/: authbg-signin-{iphone,android,desktop}.png, authbg-signup-iphone.png, authbg-forgot-iphone.png, authbg-signin-iphone-light.png, authbg-signin-iphone-reduced-motion.png, authbg-signin-iphone-recording.{gif,mp4}, auth-bg.mp4.

## 2026-12-09 — Build 2026.12.09-authbg: replaced sign-in background clip (v2), NOT deployed
A review of the first clip found AI morphing (extra poles growing from the sled around 0:03–0:05), legs gliding/merging into shadow, and ghosting from the 0.5 s crossfade at 0:06–0:07. The old clip is kept at /workspace/auth-bg-work/auth-bg-v1.mp4.
**New clip:** three candidates, each made from a generated 9:16 still used as both image_path and last_frame_path (true-loop request), 8 s, 720p:
- (a) empty dark gym, blue light shafts, chalk dust, static racks and kettlebells — PICKED. No people, no equipment; racks/windows/light shafts stay put in frames sampled every 0.25–0.5 s.
- (b) chalked hands on a pull-up bar — hands look stable, but the loop seam showed outlines of the hands/arms shifted (seam diff 1.44 vs median step 0.43), and hands are anatomy that can morph.
- (c) night track in rain — a dark blob/figure appears on the track mid-clip (around 5 s) and fades; rejected.
**Loop:** candidate (a) did not return exactly to its start (hard-cut seam ~1.1 vs median step ~0.09–0.16; mostly dust particle positions and floor grain). Fixed by dropping the first 8 and last 3 source frames and blending only 4 frames (0.17 s) of the tail into the head, done frame-by-frame in Python (ffmpeg xfade gave a wrong result). The wrap-around step in the lossless frames is 0.185 vs median 0.160. No ghosting is visible in the 4 blended frames.
**Final file:** public/media/auth-bg.mp4: 720x1280, 24 fps, 178 frames, 7.42 s, H.264 High, yuv420p, +faststart, no audio, 504,144 bytes. Poster public/media/auth-bg-poster.jpg (540 px wide, 16,333 bytes).
**Integration unchanged:** AuthBackdrop, fallbacks, globIgnores media/**, APP_BUILD 2026.12.09-authbg.
**Checks:** typecheck clean; build clean (precache 158 entries, no media in sw.js); tools/shoot-authbg.mjs ALL PASSED (iPhone/Android/desktop playing, attributes, loop wraps, reduced motion, Save-Data, load failure). test-legal, test-safety, test-share still fail as before (pre-existing).


## 2026-12-09 — Deployed sign-in video background (v2 empty-gym clip) to GitHub Pages (2:49 AM America/New_York)

- Jose approved (“Deploy live now” for Build 2026.12.09-authbg, the v2 empty-gym looping clip). No database change.
- **Frontend deploy** (fast-forward only, no force, no PR):
  - main b91f74a44c4355e0b560c25944eedc1bcdc42974 (parent 5bb9c79d33d53315594c87ab7cda3572c33d0fe7).
  - source f1c8e1212ab07304f911bf897b2f12b8e10340e4 (parent 834cf8e9a002761b59ea942b8b800a0164c0717a). This deploy entry itself was appended after the push, so it is only in the local notes.
- Build label 2026.12.09-authbg. npm run build clean. dist/version.json build 2026.12.09-authbg. dist/media/auth-bg.mp4 (504,144 bytes) and dist/media/auth-bg-poster.jpg (16,333 bytes) present; no media/ in sw.js precache (158 entries).
- Pages workflow "pages build and deployment" run 48255292835 succeeded (commit b91f74a44c4355e0b560c25944eedc1bcdc42974, created 2:49:35 AM EST, finished 2:50:00 AM EST).
- Live https://cryp2x1.github.io/hybrd/ serves assets/index-Cq8mwoi0.js and assets/index-D2TpSXO6.css (same as local dist). All 279 files in dist return 200 live and are byte-identical to local. /hybrd/version.json 200 with build 2026.12.09-authbg. /hybrd/media/auth-bg.mp4 200, video/mp4, 504,144 bytes, Accept-Ranges: bytes; a Range: bytes=0-1023 request returns 206 with Content-Range: bytes 0-1023/504144. Poster 200 image/jpeg. Routes /hybrd/, invite URL, /hybrd/sign-in, /hybrd/sign-up, /hybrd/forgot, /hybrd/reset-password and the other main routes return 200 (route paths without a trailing slash first answer 301 to the slash version, as GitHub Pages does).
- Release archives: /workspace/hybrd-releases/hybrd-dist.zip, /workspace/hybrd-releases/hybrd-source.tar.gz.
- After this is live, phones on the old service worker may need to fully close and reopen the app (twice if needed) until Settings shows Build 2026.12.09-authbg.


## 2026-12-09 — Section background loops (Build 2026.12.09-pagebg, NOT deployed)
Jose asked (pt39u) for looping background videos on Home, Social, Record, Train and Fuel that match each section, same approach as the sign-in clip. Built and tested locally only; waiting on Jose's approval before any deploy.
- Scenes (all generated: still -> video with image_path = last_frame_path, then trim + <=4-frame linear blend at the seam; no people, no text/logos, dark and moody, 9:16, 720x1280 24fps H.264 High CRF 26, faststart, no audio):
  - Home: rooftop at dawn with a rig, kettlebells and a rower, haze over the skyline (daily hub / hybrid training). bg-home.mp4 286,188 B, 7.42s, blend L=4. Candidate 1 rejected: skyline towers dissolved into fog and came back; c2 prompt kept the skyline fixed.
  - Social: warm after-hours gym, bokeh pendant lights, empty (community feel). bg-social.mp4 413,328 B, 7.71s, L=3.
  - Record: wet park road at blue hour, streetlights, mist (outdoor sessions). bg-record.mp4 593,003 B, 7.29s, L=4. c1 rejected (crack lines/puddles appeared on the road), track-still c3 rejected (nonsense crossing lane lines). Blend step ~2x median — the softest seam of the five.
  - Train: outdoor calisthenics park at dusk, pull-up and parallel bars. bg-train.mp4 558,763 B, 7.29s, L=4.
  - Fuel: dark kitchen counter, meal-prep bowl (rice, chicken, broccoli, avocado), eggs, veg, rising steam. bg-fuel.mp4 411,475 B, 7.42s, L=4.
  - Posters (540px JPG): home 21,652; social 24,656; record 51,696; train 26,833; fuel 26,948. Files in public/media/bg-<section>.mp4/.jpg; media/** stays out of the SW precache (checked: no media/ in sw.js).
  - Frame checks: 0.5s contact sheets, per-frame step diffs, per-block max change vs frame 0 (catches things appearing), seam/wrap diff. Work files in /workspace/pagebg-work/.
- Code:
  - New src/components/PageBackdrop.tsx: LoopBackdrop (shared with sign-in), sectionFor(pathname) (exact top-level paths only: / /social /record /train /fuel), setBackdropOff/useBackdropOff switch, reduced-motion and Save-Data -> poster only, onError -> video removed, pause when tab hidden, src removed + load() on unmount (one video at a time, keyed per section).
  - src/components/AuthBackdrop.tsx now uses LoopBackdrop (same class names, same behaviour).
  - src/App.tsx renders <PageBackdrop> as a fixed full-bleed layer behind .main on section routes; sub-pages (e.g. /train/log, /progress) get none.
  - src/pages/Record.tsx turns the backdrop off while its map is shown (safety net).
  - src/styles.css: .page-bg block, stronger shade than sign-in (dark 58/72/88%, light 74/84/93% of --bg), cards 92% opaque, no blur, theme tokens only.
  - src/lib/version.ts APP_BUILD 2026.12.09-pagebg. New tools/shoot-pagebg.mjs (demo dist on :4182).
- Record handling: no video behind the map or live tracking. Outdoor run/walk/ride open the map-first screen -> no backdrop. Recording/paused/live -> no backdrop. The clip only shows on the classic start screen (Indoor / treadmill / indoor bike), decided in App from recorder state so it never flashes.
- Tests: tsc clean; npm run build clean; tools/shoot-pagebg.mjs ALL PASSED; tools/shoot-authbg.mjs ALL PASSED; tools/test-*.ts all pass except the 3 pre-existing failures (test-legal theme tokens, test-safety theme tokens, test-share "/a opens without onboarding").
- Previews: /workspace/hybrd-previews/pagebg-<section>-iphone.png, pagebg-train-android.png, pagebg-home-iphone-light.png, pagebg-fuel-iphone-light.png, pagebg-home-desktop.png, bg-<section>.mp4.
- Concerns: headless Chrome only, not yet on Jose's iPhone / wife's Android; each section streams ~0.3-0.6MB the first time and is not cached offline; Record clip rarely seen because outdoor is map-first.

## 2026-12-09 — Section background loops v2 (seam fix, not deployed)
- Video review flagged v1 section clips for loop-point jumps. v1 backed up in /workspace/auth-bg-work/pagebg-v1/.
- Home, Social, Record: ping-pong loops (forward + reverse, duplicate end frames dropped), ~14.5–15.3s; Record has tmix=3 deflicker. Reviewed: seamless, approved.
- Train, Fuel: new stills (calisthenics plaza at dusk; salmon meal-prep counter) animated with a subpixel cosine breathing zoom 1.00→1.05→1.00 over 288 frames (12s), rendered in Python/PIL (/workspace/auth-bg-work/pagebg-v2/zoom.py). Train has film grain + CRF 21 to stop sky banding (1.3MB). Generated-motion versions rejected (anti-gravity dust in reverse, AI streak artifacts, popping dust at wrap).
- Sizes: home 344KB, social 520KB, record 559KB, train 1.30MB, fuel 363KB. Posters regenerated.
- tsc + build clean; tools/shoot-pagebg.mjs ALL PASSED. Build label still 2026.12.09-pagebg. Deploy clone /workspace/hybrd-deploy/repo needs these new media copied in at deploy time.

## 2026-12-09 — Deployed: section video backgrounds (Build 2026.12.09-pagebg)
Jose approved with "Deploy live now". Deployed and verified live.
- Pre-deploy: npm run typecheck clean; npm run build clean; dist/version.json build 2026.12.09-pagebg; dist/media has bg-{home,social,record,train,fuel}.mp4/.jpg + auth-bg.
- Packages: /workspace/hybrd-releases/hybrd-dist-pagebg.zip (dist zip via Python shutil.make_archive), /workspace/hybrd-releases/hybrd-source-pagebg.tar.gz (excludes node_modules, dist, screenshots, .env*, tools/usda; same layout as previous tarball).
- source branch: 41f8528 "Build 2026.12.09-pagebg: section video backgrounds" (on top of local 2cb48e0, which had v1 media; media replaced with v2 finals). Tree matches /workspace/hybrid-fit-app (excluding .git/node_modules/dist/screenshots/tools/usda). Pushed fast-forward f1c8e12..41f8528.
- main branch: 9dcdb4b "Add looping section video backgrounds for Home, Social, Record, Train, Fuel (build 2026.12.09-pagebg)". dist at root, README.md kept. Pushed fast-forward b91f74a..9dcdb4b. No force, no PR.
- GitHub Pages run 48284960641: success (commit 9dcdb4b).
- Live checks: version.json 200 = {"version":"1.5.0","build":"2026.12.09-pagebg","builtAt":"2026-12-09T10:47:03.004Z"} (identical to local); live index.html byte-identical to dist (index-CN6-eOF_.js, index-BdRCDdC5.css); bg-home/social/record/train/fuel.mp4 GET 200 + Range bytes=0-1023 -> 206, bytes identical to local; posters 200 identical; auth-bg.mp4 and auth-bg-poster.jpg 200 identical; sw.js does not precache media/.
- Routes: /hybrd/ 200; /hybrd, /hybrd/social, /hybrd/record, /hybrd/train, /hybrd/fuel 301 -> trailing slash -> 200; /hybrd/home 404 status but body is 404.html SPA shell (Home lives at /, there is no /home route).

## 2026-12-09 — Strava removed completely (Build 2026.12.09-nostrava, NOT deployed)
Jose asked (pt40u) to remove all Strava features from the app. Done locally only; nothing pushed, deployed or changed in live Supabase. Waiting on Jose's approval to deploy. Pre-change backup: /workspace/nostrava-work/hybrid-fit-app-before-nostrava.tar.gz.
- Strava features that existed (all removed): Connect with Strava OAuth + consent sheet (Devices & integrations), token exchange via Supabase Edge Function / Cloudflare Worker, activity sync (7/30/90 days, auto-sync on open, 7-day IndexedDB cache), "from Strava" badges, View on Strava link, Powered by Strava logo and official button assets, full-route/HR streams loading on activity detail, hide/remove Strava activity, merge of Strava activities into the workouts list with duplicate hiding, Strava-specific share block, Settings search entry, Help text, Strava wording in privacy/terms/health-data/delete-account, README + SETUP.md section, config.js keys (stravaClientId/stravaTokenUrl).
- Deleted: src/lib/strava.ts, src/components/Strava.tsx, supabase/functions/strava-token/, workers/strava-token/ (whole workers/ folder), public/brand/strava/ (whole public/brand/), tools/test-strava-fn.mjs.
- New: src/components/SourceBadge.tsx (generic "Imported · device" badge for file imports, moved out of Strava.tsx), src/lib/legacy.ts (clearLegacyData(): removes hybrd:strava-* localStorage keys and the hybrd:strava-cache:* IndexedDB entries on every load, never throws; called from main.tsx), tools/shoot-nostrava.mjs.
- Edited: main.tsx, store.tsx (no Strava merge/sync/hide), useShare.tsx, types.ts (hr.from and extId comments), config.ts, hr.ts, settingsIndex.ts, privacy.ts, import/common.ts, burn.ts, sources.ts, HeartRate.tsx, ShareSheet.tsx, WorkoutDetail.tsx, Devices.tsx, Me.tsx, Settings.tsx, Help.tsx, Burn.tsx, Import.tsx, Train.tsx, RecordMapScreen.tsx, styles.css (strava tokens/classes), public/config.js, legal md (health-data, terms, privacy, delete-account), README.md, SETUP.md (section 9 replaced by "(Reserved)" so later section numbers are unchanged), version.ts, tools tests (test-record-map, test-settings, test-share, test-legal, test-theme, export-legal, shoot-devices).
- Generic features kept: .fit/.tcx/.gpx import, "Imported" badge, GPX export, Bluetooth HR, Spotify, activity sharing. mapSport keeps its generic trainer/VirtualRide handling.
- Legal text: Strava mentions removed from privacy/terms/health-data/delete-account; LEGAL_VERSIONS NOT bumped (content only got shorter; no new data use). Jose may want to decide whether to bump for re-acceptance.
- Supabase: no Strava tables/columns/migrations existed (schema.sql has none), so no migration added. Live cleanup (needs Jose's OK, not done): delete Edge Function strava-token if it was ever deployed (it was not configured: stravaClientId/stravaTokenUrl were empty in config.js), and remove secrets STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, ALLOWED_ORIGINS (only if nothing else uses it). Also revoke/delete the Strava API app at strava.com/settings/api if one was created. Cloudflare Worker hybrd-strava-token likewise if deployed.
- Checks: tsc clean; npm run build clean (version.json 2026.12.09-nostrava); tools/test-*.ts all pass except the same 3 pre-existing failures (test-legal theme tokens, test-safety theme tokens, test-share "/a opens without onboarding"); tools/shoot-nostrava.mjs ALL PASSED (legacy keys + IndexedDB cache cleared, no Strava text on Devices, Settings, Import, History, Activity, Share sheet, Help, Record, Me; settings search "strava" empty, "spotify" works). tools/shoot-devices.mjs is stale (fails on Me/Record selectors unrelated to Strava), syntax checked only.
- rg -i strava: src = only version label and src/lib/legacy.ts (intentional cleanup keys); dist = the same plus the third-party fit-file-parser FIT manufacturer table (id 265 "strava", cannot be removed, never shown in the UI).
- Previews: /workspace/hybrd-previews/nostrava-{devices,devices-bottom,settings,settings-search-strava,import,history,activity,share,help-devices,record,me}.png (iPhone 390x844 @2x).


## 2026-12-09 — Deployed: Strava removed (Build 2026.12.09-nostrava)
Jose explicitly approved deploying Build 2026.12.09-nostrava live.
- Pre-deploy: npm run typecheck clean; npm run build clean; dist/version.json build 2026.12.09-nostrava.
- Packages: /workspace/hybrd-releases/hybrd-dist-nostrava.zip, /workspace/hybrd-releases/hybrd-source-nostrava.tar.gz.
- Incident: while mirroring the source, a Python sync script's exclusion check used lstrip('./'), which also stripped the leading dot of ".git", so the deploy clone's .git directory (/workspace/hybrd-deploy/repo/.git) was deleted. Nothing had been committed or pushed yet. Fixed by cloning https://github.com/Cryp2X1/hybrd fresh and moving its .git into the deploy clone (remote main 9dcdb4b, source 41f8528 intact). Working tree was already the correct mirrored source. Lesson: protect .git by path component, not by prefix.
- source branch: 9acd251 "Build 2026.12.09-nostrava: remove all Strava features". Pushed fast-forward 41f8528..9acd251. Tree identical to /workspace/hybrid-fit-app (diff -rq, excluding node_modules/dist/screenshots/.env/tools/usda/.git). Deleted from branch: src/lib/strava.ts, src/components/Strava.tsx, supabase/functions/strava-token, workers/, public/brand/, tools/test-strava-fn.mjs.
- main branch: 339fcbc "Remove Strava features from the live app (build 2026.12.09-nostrava)". dist at root, README.md and .nojekyll kept, brand/ removed. Pushed fast-forward 9dcdb4b..339fcbc. No force, no PR.
- GitHub Pages run 48328688417: success.
- Live checks: version.json = 2026.12.09-nostrava; index.html, index-CC5ecva_.js, index-BDlbwCBv.css byte-identical to local; /hybrd/, /hybrd/social/, /hybrd/record/, /hybrd/train/, /hybrd/fuel/ 200; bg-home/social/record/train/fuel.mp4 200 and Range 206; /hybrd/brand/strava/*.svg 404; old assets/Strava-CaCttvbc.js 404; live JS "strava" strings only: build label, legacy cleanup key names (hybrd:strava-cid/url/tok/state/meta, hybrd:strava-cache), FIT parser manufacturer id 265.
- Supabase: not touched. No Strava tables/columns exist. Possible optional cleanup (needs Jose's OK): delete strava-token Edge Function if ever deployed, remove STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET secrets.



## Train › Meditation — built 10 Dec 2026 (Build 2026.12.10-meditate, local only, NOT deployed)
- **What:** a Meditation section inside Train: a **Meditate** tab on /train (`/train?tab=meditate`, sub-sections `&m=start|learn|progress`, level filter `&ml=beginner|intermediate|expert`) plus an entry card on Train › Programs and a summary card at the top of Train › History. Routes: `/train/meditate` (redirects to the tab; also a postbuild route copy), `/train/meditate/:id` (session detail + full-screen player, `?day=N` for the Start Here path, `?min=` length), `/train/meditate/learn/:id` (lessons; dynamic routes use the 404 fallback).
- **Content (`src/data/meditation.ts`):** 20 guided sessions. Beginner (3–10 min): First Breath, Box Breath Reset, Body Scan Reset, Counting Breaths, Kindness for Five, Post-Workout Downshift, Ten-Minute Anchor. Intermediate (10–20 min; Pre-Race has a 6-min option): Noting Practice, Open Awareness, Loving-Kindness, Pre-Race Focus, Walking Meditation, Word Anchor, Wind-Down Body Scan. Expert (15–45 min): Silent Sit (bells only), Open Sky, Long Body Scan, Deep Rest (NSDR-style), Advanced Noting, Race-Week Rehearsal. 7-day **Start Here** path (3 → 8 min, one lesson a day, never resets). 11 **Learn** lessons: what it is, why athletes, posture, breathing, mind wandering, how long/when, habit, obstacles, myths, styles, practice safely.
- **Logic (`src/lib/meditate.ts`, pure/Node-testable):** cue anchors (seconds from start / before end / fraction) resolved per chosen length (crowded cues nudged ≥ 8 s apart, never dropped), repeat reminders for long sits, interval bell times, breathing pacers (box 4·4·4·4, cyclic sighing, 4·6 long exhale, even 5·5), `safePacer` swaps holds for 5·5 when Mind health answers advise against holds (`toolStatus('box', quiz)`), orb scale, stats/streaks, Start Here progress, prefs.
- **Player (`src/pages/MeditateSession.tsx`):** full-screen, safe-area padded, light/dark; timed text cues (aria-live), progress ring, breathing orb with phase label + count (reduced motion → no scaling, a progress bar instead), pause/resume/end (end after ≥ 60 s logs the minutes, marked `partial`), screen wake lock via `acquireWakeLock`. Audio (`src/lib/meditateAudio.ts`): synthesized singing-bowl bell (Web Audio partials, no audio files) at start, optional intervals (off/2/5/10 min) and 3 strikes at the end; optional voice guidance via speechSynthesis (prefers Samantha/Ava/Google US English…, rate 0.88, cancels before each cue so nothing piles up). iOS: AudioContext + first utterance are unlocked inside the Begin/Resume tap; `navigator.audioSession.type = 'transient'` like the rest of the app.
- **Logging:** completed sessions go into the existing `mindsessions` collection (→ `mind_sessions`, no schema change: data is jsonb) as `{ kind: 'meditate', ref: <session id>, minutes, secs, level, path?: 'start:N', partial? }`. `SessionKind` gained `'meditate'`; the extra fields are optional, so older rows and Mind's stats/program progress keep working (Mind's 7-day minutes now include meditation). Prefs (voice, bell, interval, habit plan) live on `profile.meditate` and sync with the profile. Sample data adds 4 meditation sessions (Start Here days 1–3 + one Downshift).
- **Settings/Help:** Settings › Sounds & voice cues has a Meditation card (`id="meditation"`, voice + bells) and a search item “Meditation voice guidance & bells”; Help has a “Meditation — voice, bells and the screen” section (`#meditation`).
- **Wording:** general wellness only. A test fails on treat/cure/diagnose/guarantee/“proven” wording. Every number shown cites its study (47% mind-wandering → Killingsworth; 66 days / 18–254 → Lally; ~8% adverse effects → Farias/NCCIH; 13 min × 8 weeks → Basso; athlete meta-analysis → PMC11210447 with “promising, not proven”). Safety note + 988 crisis strip on every meditation screen; breathwork caution (never in/near water or driving; no holds if pregnant, heart/lung condition, epilepsy, panic). Trauma-sensitive cues (eyes open is fine, choose your anchor, stop any time).
- **Sources:** 21 new `med-*` entries in `src/data/sources.ts` (NCCIH ×2, Mayo, Harvard Health, UCLA Mindful, GGSC ×3, UMass MBSR, Lutz 2008, Basso 2019, Killingsworth 2010, Lally/Surrey, Treleaven, RLSS UK, athlete meta-analysis 2024, Sharpe yoga nidra pilot, Kjaer 2002, Mindful.org posture, U Tejaniya, Mahasi) plus existing mind-* ones (Balban, Röttger, Goyal, Farias, imagery, Gollwitzer, Bühlmayer). Research write-up with URLs: `/workspace/hybrd-meditation-research/research.md` (raw page copies beside it).
- **Files:** new `src/lib/meditate.ts`, `src/lib/meditateAudio.ts`, `src/data/meditation.ts`, `src/components/MeditateHub.tsx`, `src/pages/MeditateSession.tsx`, `src/pages/MeditateLesson.tsx`, `src/meditate.css`, `tools/test-meditate.ts`, `tools/shoot-meditation.mjs`. Changed `src/pages/Train.tsx`, `src/App.tsx`, `src/lib/mind.ts`, `src/lib/types.ts`, `src/lib/sample.ts`, `src/lib/settingsIndex.ts`, `src/pages/Settings.tsx`, `src/pages/Help.tsx`, `src/data/sources.ts`, `src/lib/version.ts` (APP_BUILD 2026.12.10-meditate), `tools/postbuild.mjs`.
- **Checks:** `npm run typecheck` + `npm run build` clean. `tools/test-meditate.ts` 61/61. `tools/shoot-meditation.mjs` 56 checks pass (clock fast-forwarded by scaling performance.now in the test page; no test hooks in the app) → 22 previews `/workspace/hybrd-previews/meditate-*.png` (iPhone dark, `android-*`, `light-*`, reduced motion). All other tools/test-*.ts pass except the 3 known pre-existing failures (test-legal theme tokens, test-safety theme tokens, test-share “/a opens without onboarding”).
- **Caveats:** tested in headless Chrome only — real iPhone/Android needed for voice (voices differ per device; iOS may need a pause/resume if the first cue is silent), the iPhone Silent switch can mute Web Audio bells, and locking the screen/switching apps pauses timers. Backup before changes: `/workspace/meditate-work/hybrid-fit-app-before-meditate.tar.gz`. Deploy needs Jose's approval (standard procedure; nothing new in Supabase).


## Deploy: Build 2026.12.10-meditate (Meditation) — live 10 Dec 2026, ~1:50 AM Eastern
- Jose explicitly approved deploying. Deployed locally from /workspace/hybrid-fit-app; typecheck + `npm run build` clean; dist/version.json = 2026.12.10-meditate (builtAt 06:48:25 UTC = 1:48 AM Eastern).
- Packages: `/workspace/hybrd-releases/hybrd-dist-meditate.zip`, `/workspace/hybrd-releases/hybrd-source-meditate.tar.gz` (excludes node_modules, dist, screenshots, .env* except .env.example which was already tracked, tools/usda).
- Clone /workspace/hybrd-deploy/repo: .git backed up to `/workspace/hybrd-deploy/git-backup-before-meditate`. Mirror scripts (/workspace/meditate-work/mirror.py, mirror-main.py) skip any path whose first component is `.git`.
- **source** 9acd251 → **86b444d** “Build 2026.12.10-meditate: meditation section” (22 files, fast-forward). **main** 339fcbc → **4b31f0f** same message (dist at root + README.md + .nojekyll; 50 stale hashed assets removed; fast-forward, no force, no PR).
- Pages run **48490485734** completed: success (06:50 UTC = 1:50 AM Eastern).
- Live verification: version.json = 2026.12.10-meditate. All 290 files in dist are byte-identical live (incl. index.html, main JS index-aFUvoRfe.js, CSS index-BDlbwCBv.css, lazy MeditateSession-DaJZgtIJ.js, MeditateLesson-DQzssI3O.js, meditate-EZXbjPl1.js, meditate-Dc7HUXpV.css, Train-q-qYvi9o.js, sw.js). Routes: /hybrd/ 200, /hybrd/train/ 200, /hybrd/train/meditate/ 200, /hybrd/train/?tab=meditate 200; deep /hybrd/train/meditate/first-breath and /hybrd/train/meditate/learn/wandering return HTTP 404 with the SPA shell (same bytes as index.html), same as other dynamic routes like /hybrd/mind/breathe/sigh — the app loads and routes normally. bg-{home,social,record,train,fuel}.mp4: GET 200, Range 206, identical to local.


## 2026-12-10 — Build 2026.12.10-voicecues: voice countdown + distance announcements (LOCAL ONLY, not deployed)
Request (Jose): voice countdown for the last 10 s of timers, voice announcement at every mile/km on run/walk/bike, with On/Off for both.
- New src/lib/voiceCues.ts: shared engine. speakNow/cancelVoice/primeVoice, pickVoice (moved from meditateAudio; meditation reuses it), Spotify ducker forwarded from cues.setDucker.
  Pure countdownTick/simulateCountdown: each number 10…1 once per phase key at the moment the clock shows it; the first tick of a phase never speaks (so <10 s phases count only what's left: 5 s get-ready = 4…1, 10 s rest = 9…1); late ticks skip, never catch up; pause cancels; resume never repeats; time jumping back counts again; count-up targets flag an end.
  distanceCrossing (monotonic, 1 cm epsilon) + splitPhrase/spokenDuration/paceClock. useVoiceCountdown hook (kind 'calm' = slower, softer, separate toggle).
- Prefs: Profile.voiceCues { countdown (default ON), distance (default ON), calm (meditation + breathwork, default OFF) }; App sets them synchronously each render.
  unlockAudio() primes speech on iOS when either toggle (or Voice cues) is on.
- Wired: useSequence (Countdown, Intervals, Tabata, EMOM, AMRAP, program "plan" and ultra session timers) with end cues Go/Rest/Time (phase name instead when general Voice cues is on); Logger rest timer (skip cancels, 10 Hz near the end, no "Go" replay on reload); Backyard bell + scheduled start; HYROX Sim target finish ("Target time"); Mind Recover routines (every move + get-ready, "Next"/"Time"); Breathe + Meditation (calm, default off, no end word: the bell is the cue).
  Recorder: announcements moved out of profile.voice to the distance toggle; RecState.announced persisted; mi↔km switch resets the counter (no burst); restored sessions default to completed units.
- NOT covered (no end to count to): Stopwatch / guided "for time" stopwatch, HYROX Sim without a target, Record indoor/treadmill/indoor bike (count-up, no live distance: entered at the end; step-based estimate deliberately not announced), Fasting/Sleep (hours-long trackers).
- UI: Settings › Sounds & voice cues card "Voice countdown & distance" (#voice-countdown, #distance-announcements, Test voice) + "Gentle end countdown" in the Meditation card; Timers chip "Voice countdown: On/Off" (all timer tabs except Stopwatch); Record map More sheet + classic screen toggle; settings search items; Help #voice-cues (honest iOS/Android lock-screen limits; no audio keep-alive hack); src/components/VoiceToggles.tsx.
- Tests: tools/test-voicecues.ts 58/58; tools/shoot-voicecues.mjs all pass (speech stub + fake GPS + skewed Date.now). test-meditate build-stamp check now accepts later builds (61/61). Full suite: only the 3 known failures (legal tokens, safety tokens, share /a).
- Previews: /workspace/hybrd-previews/voicecues-*.png (settings, settings-meditation, timer-running, record-more, record-run, help, android-tabata, light-settings, light-timer).
- Backup before changes: /workspace/voicecues-work/hybrid-fit-app-before-voicecues.tar.gz. Deploy only after Jose approves.


## Deploy: Build 2026.12.10-voicecues (voice countdown + distance announcements) — live 10 Dec 2026, ~4:57 AM Eastern
- Jose explicitly approved deploying. Typecheck + npm run build clean; dist/version.json = 2026.12.10-voicecues (builtAt 09:55:37 UTC = 4:55 AM Eastern).
- Packages: /workspace/hybrd-releases/hybrd-dist-voicecues.zip, /workspace/hybrd-releases/hybrd-source-voicecues.tar.gz (same excludes as before).
- Clone /workspace/hybrd-deploy/repo: .git backed up to /workspace/hybrd-deploy/git-backup-before-voicecues; mirror scripts from /workspace/meditate-work/ skip any path whose first component is .git.
- source 86b444d → 0a61d88 "Build 2026.12.10-voicecues: voice countdown and distance announcements" (24 files, fast-forward). main 4b31f0f → e7c9cbb, same message (dist at root + README.md + .nojekyll, 40 stale hashed assets removed, fast-forward, no force, no PR).
- Pages run 48519857041: success (09:57:36 UTC = 4:57 AM Eastern).
- Live: version.json = 2026.12.10-voicecues. All 292 dist files byte-identical live (one transient 503 on mind/help/index.html in the first pass; 200 and identical on retry). Routes 200: /hybrd/, /hybrd/train/, /hybrd/record/, /hybrd/settings/, /hybrd/timers/, /hybrd/train/meditate/. /hybrd/help/, /hybrd/train/meditate/first-breath/, /hybrd/mind/breathe/sigh/ return HTTP 404 with the SPA shell (404.html == index.html), expected for routes without a postbuild copy. bg-{home,social,record,train,fuel}.mp4: GET 200 + identical, Range 206.


## 2026-12-10 — Build 2026.12.10-confirm: in-app alert dialogs instead of the browser confirm popup (LOCAL ONLY, not deployed)
Request (Jose): when deleting any activity the button should look native and the popup should look like a real warning alert, with warning colours.
- New src/lib/confirm.ts (pure): askConfirm(opts) / useConfirm() promise helper (resolves true only on the confirm button; no provider = false), GHOST_MS = 280, isGhostTap, wording helpers (countFact, durationFact, compactFacts), last-tapped-control memory for focus restore (iOS buttons don't take focus on tap).
- New src/components/ConfirmDialog.tsx (ConfirmProvider mounted in main.tsx) + src/confirm.css: centred alert card on a dimmed, blurred backdrop (var(--scrim)), tinted icon circle (trash / ban / refresh…), Anton title, body, fact chips (e.g. "1 exercise · 1 set logged · 3 sec"), "This can't be undone." line, solid red (danger) or amber (caution) button with a verb-noun label, neutral Cancel ("Keep training", "Keep it") that holds the focus. role=alertdialog, aria-modal, labelledby/describedby, Tab trap, Escape/backdrop = cancel, focus restored, body scroll locked, light haptic (vibrate where supported), entrance animation off under reduced motion, iPhone safe areas, z-index 3000 (above photo viewers), route change cancels the question, one at a time (queued).
- Tokens: --danger-fill/-fill-hi/-fg/-soft/-line and --caution-t/-fill/-fill-hi/-fg/-soft/-line in both themes (contrast tested: white on red >= 4.5, dark on amber >= 7, red/amber text on the surface >= 4.5). New Icon "alert".
- .btn.danger is now one outlined-danger style everywhere (transparent, red border, soft hover, solid red on press). Logger Discard now has a trash icon and the same height as Finish & save.
- Replaced all 27 native confirm() calls (Logger discard; Record discard; WorkoutDetail delete; Train template; MeditateHub session; Social post/story/comment/unfriend/block/delete profile; Messages delete chat/leave group/unsend/delete request/block/remove member; Safety restrict/reset demo/suspend; DataPage delete all). Gallery's own confirm sheet and the Coach/Weight-loss "tap again to delete" buttons now use the same dialog. Added confirmations where deleting had none: food log item, fasting entry, sleep night, journal entry, mind check-in, burn entry, coach/WL plan Remove, profile photo remove.
- Left alone: Logger "Template name" text prompt() and ShareSheet's clipboard-fallback prompt() (text input, not a confirmation); caffeine log row and typed-steps clear (trivial, undo is easy). No alert() existed in src.
- Tests: tools/test-confirm.ts 42/42; tools/shoot-confirm.mjs all pass (native confirm trapped, ghost taps, Cancel/Escape/backdrop keep, Confirm discards, delete activity 25 -> 24, caution variant, reduced motion). test-voicecues build-tag check now accepts later builds. Full suite: only the 3 known failures.
- Previews: /workspace/hybrd-previews/confirm-*.png. Backup: /workspace/confirm-work/hybrid-fit-app-before-confirm.tar.gz. Deploy only after Jose approves.


## Deploy: Build 2026.12.10-confirm (in-app warning dialogs) — live 10 Dec 2026, ~6:29 AM Eastern
- Jose explicitly approved deploying. Typecheck + npm run build clean; dist/version.json = 2026.12.10-confirm (builtAt 11:28:36 UTC = 6:28 AM Eastern).
- Packages: /workspace/hybrd-releases/hybrd-dist-confirm.zip, /workspace/hybrd-releases/hybrd-source-confirm.tar.gz (same excludes).
- Clone /workspace/hybrd-deploy/repo: .git backed up to /workspace/hybrd-deploy/git-backup-before-confirm; mirror scripts (/workspace/meditate-work/) skip any path whose first component is .git.
- source 0a61d88 → f7ed7c7 "Build 2026.12.10-confirm: in-app warning dialogs" (31 files, fast-forward). main e7c9cbb → 323cf29, same message (dist at root + README.md + .nojekyll, 62 stale files removed, fast-forward, no force, no PR).
- Pages run 48535797665: success (11:29:18 UTC = 6:29 AM Eastern).
- Live: version.json = 2026.12.10-confirm. All 293 dist files byte-identical live. Routes 200: /hybrd/, /hybrd/train/, /hybrd/record/, /hybrd/settings/, /hybrd/timers/, /hybrd/train/log/, /hybrd/train/meditate/. /hybrd/help/ and deep dynamic routes (e.g. /hybrd/train/meditate/first-breath/, /hybrd/mind/breathe/sigh/) return HTTP 404 with the SPA shell (expected). bg-{home,social,record,train,fuel}.mp4: GET 200 + identical, Range 206.

## 2026-12-10 — HB-20 Build 2026.12.10-voiceguide (LOCAL ONLY — not deployed, nothing pushed)
Request (Jose via owner, pt45u): meditation instructions read aloud (eyes-closed use) with an On/Off switch, and Female / Male voice options applied to every voice in the app.
- NEW src/lib/voices.ts: one voice engine. Curated name→gender map (iOS/macOS Samantha, Ava, Nicky, Daniel, Aaron, Evan, Arthur...; Windows/Edge Zira, Aria, David, Guy...; Chrome Google US/UK Female/Male; Android #female_N/#male_N + known codes), quality ranking (Premium/Enhanced/Natural > Siri > Google > local, en-US first), novelty voices (Fred, Albert, Zarvox, Bad News...) never auto-picked, resolveVoice() with honest fallbacks: no voice of that gender -> best available at pitch 0.8 (male) / 1.18 (female) as a LAST resort + note in the UI; empty list -> browser default, never throws.
- voiceCues.ts: every utterance (speakNow = countdown, distance, interval cues; speakGuidance = meditation + lessons) goes through applyVoice(), so ONE setting changes all voices. speakGuidance: sentence-by-sentence at rate 0.88 with pauses (850 ms after an ellipsis, 500 ms sentence, 260 ms clause), queued so a cue never cuts the previous one off, stale queued cues (>20 s) dropped, cancel token; fallback timer if an engine never fires 'end'. cancelVoice() stops chain + queue; isSpeaking().
- Profile: voiceCues.gender ('female' default) + voiceCues.voiceName (optional, per-device; ignored where not installed because the profile syncs). meditate.voice now defaults ON (medPrefs). App.tsx calls setVoiceChoice(voiceChoiceOf(profile)) each render like setVoicePrefs.
- Meditation session: setup card has the On/Off toggle + compact Female|Male picker with Preview; player chips are now labelled "Voice on/off" and "Bells on/off"; picker also shows while paused. Opening bell: first cue waits 3 s (silent iOS unlock happens in the Begin tap; with bells off the first cue still starts inside the tap). Interval bells: guidanceDelay() waits for the bowl to ring out. Pause/End/leave stop speech; Resume repeats the current cue only if it began <=25 s ago; no guidance in the last 11 s when the optional gentle end count is on. Pacer labels ("Breathe in") use isSpeaking() instead of touching speechSynthesis.
- Lessons: "Listen to this lesson" button (paragraph pauses, rate 0.92, stops on leave / Stop) with the picker while listening.
- UI: Settings > Sounds & voice cues > new Voice card (id voice-choice): Female|Male, named voices (up to 4 per gender + "Best available"), Preview, "Speaking now", fallback note, device-specific "get more voices" line. Timers: "Voice: Female/Male" chip next to Voice countdown (tap flips + previews). Record > More: compact picker. Settings search item "Voice: female or male"; Help section #voice-choice with honest iPhone/Android caveats; Help meditation line updated (on by default).
- Tests: tools/test-voiceguide.ts (74 checks: per-device voice lists, fallbacks, chunking, pacing simulation over all 40+ sessions/lengths (worst lag 3 s = the opening bell, last line ends >=9 s before the closing bell), wiring). tools/shoot-voiceguide.mjs (headless, speechSynthesis stub with late-loading iPhone / Android / female-only / empty voice lists; all checks pass). Older tests updated for the new defaults (test-meditate voice default ON + guided speech wiring; test-voicecues types string; test-confirm build tag loosened).
- Results: tsc clean; npm run build ok; all tools/test-*.ts pass except the 3 known allowed failures (test-legal theme tokens, test-safety theme tokens, test-share "/a opens without onboarding"); shoot-meditation, shoot-voicecues, shoot-confirm regressions pass.
- Previews: /workspace/hybrd-previews/voiceguide-*.png (session-setup, session-player, session-paused, session-voice-off, settings-voice, timers, record-more, lesson-listen, android-settings-voice, nomale-settings-voice). Backups: /workspace/voiceguide-work/ (before tarball + after/ copies of touched files).
- Piper TTS evaluation (recommendation: NOT now): engine moved to GPL (OHF-Voice/piper1-gpl; the old rhasspy/piper repo was MIT); voice licenses are per dataset: ryan = CC BY-NC-SA 4.0 (non-commercial), alan = all rights reserved / not for commercial use, lessac = Blizzard 2013 licence (own terms, must be read), libritts_r = CC BY 4.0 (904 speakers, fine-tuned from lessac), newer Piper 1.5 voices (amy etc.) say "see URL". A medium model is ~63 MB (runtime only needed offline). Unique meditation sentences = 276 (~11k chars, ~14 min of speech per voice) so pre-rendered Opus clips would be only ~3-5 MB per voice; the blocker is a clearly commercial-safe, calm male + female voice pair and per-sentence audio sync, not size. Revisit before premium: pick CC0 / CC BY datasets, render offline, ship as an optional "Studio voice" pack with attribution.
- Honest caveats: web apps cannot read gender from a voice (hence the name map; an unrecognised voice may be "unknown"); iPhone needs a tap to unlock speech (Begin / Preview / chips do this) and Silent mode can mute it; Chrome on Android often exposes only the Google voices installed on the phone (sometimes one gender); screen lock pauses the page on iOS; the web cannot lower other apps' audio (Spotify ducking exists when connected).

## Deploy: Build 2026.12.10-voiceguide (HB-20 spoken meditation guidance + Female/Male voice) — live 10 Dec 2026, ~8:49 AM Eastern
- Jose approved deploying. Typecheck + npm run build clean; dist/version.json = 2026.12.10-voiceguide (builtAt 13:48:41 UTC = 8:48 AM Eastern).
- Packages: /workspace/hybrd-releases/hybrd-dist-voiceguide.zip, /workspace/hybrd-releases/hybrd-source-voiceguide.tar.gz (same excludes; built before this deploy entry was appended).
- Clone /workspace/hybrd-deploy/repo: .git backed up to /workspace/hybrd-deploy/git-backup-before-voiceguide; mirror scripts (/workspace/meditate-work/) skip any path whose first component is .git.
- source f7ed7c7 → 49a67d9 "Build 2026.12.10-voiceguide: spoken meditation guidance + Female/Male voice for all voices" (23 files, fast-forward). main 323cf29 → 2a249c8, same message (dist at root + README.md + .nojekyll, fast-forward, no force, no PR).
- Pages run 48560508809: success.
- Live: version.json = 2026.12.10-voiceguide. All 294 dist files byte-identical live. Routes 200: /hybrd/, /hybrd/train/, /hybrd/record/, /hybrd/settings/, /hybrd/settings/help/, /hybrd/timers/, /hybrd/train/log/, /hybrd/train/meditate/. /hybrd/help/ and deep dynamic routes (/hybrd/train/meditate/first-breath/) return 404 with the SPA shell (expected). bg-{home,social,record,train,fuel}.mp4: GET 200, Range 206.
- Note: source commit 49a67d9 does not contain this deploy entry (it was appended afterwards); the entry is in the local APP-BUILDER-NOTES.md and will ride the next source push.

## 2026-12-10 — voicefix investigation (no code changed; no build)
- Report: "The preview doesn't work, the voice doesn't neither" on the live 2026.12.10-voiceguide build. Jose then confirmed voice works now (most likely an old cached build / service worker). Investigation stopped; /workspace/hybrid-fit-app is identical to source commit 49a67d9 apart from this notes file. Nothing was deployed.
- Possible future hardening (NOT implemented, only if a real-device report ever comes back):
  - cancel-then-speak: speakNow()/speakGuidance() call speechSynthesis.cancel() and speak() in the same tick. Some Chrome versions drop the utterance. Safer: cancel only when something is actually speaking, and delay the next speak ~50-80 ms after a cancel; call speechSynthesis.resume() first in case the engine is stuck paused.
  - voices that are listed but silent: macOS Chrome and iOS Safari can list Premium / Enhanced / Siri voices that fail (onerror synthesis-failed, or no onstart). Ranking now prefers Premium/Enhanced over plain voices. A watchdog (no 'start' within ~3-4 s, or a fatal error code) could retry with the next-ranked voice and remember the bad one; last resort = browser default voice.
  - Android lang strings can be "en_US": normalise to "en-US" before setting utterance.lang.
  - iOS needs the first speak() synchronously inside the tap (Preview and Begin already do this; no await before it). cues.unlockAudio() primes a silent utterance, which speakNow's cancel() then removes; harmless but could be skipped when nothing real is speaking.
  - keep a strong reference to each utterance until it ends (Chrome can garbage-collect before 'end'); a fallback timer already advances the guidance chain.
  - a small hidden diagnostics readout (voices count, selected voice, last speech error) in Settings › Help would make phone reports easier.
  - After any deploy, tell Jose to hard-refresh (Cmd+Shift+R) or reopen the PWA; the service worker can serve the previous build once.

## 2026-12-10 — Build 2026.12.10-voicefix: Female / Male must be audible on real engines (LOCAL ONLY — not deployed, nothing pushed)
Report (Jose via owner, pt48u): speech works now, but "the only thing that did not work was the different men and women voices". Device unconfirmed (likely MacBook Chrome, maybe iPhone).
Root cause (confidence: MEDIUM — no real browser with audio on this box, so it is the most likely cause plus defensive fixes, not a reproduced bug):
- The quality ranking gave online Google voices a +20 bonus and on-device voices only +4. On Mac Chrome (and Windows Chrome) that made Female = "Google US English" and Male = "Google UK English Male", both REMOTE voices. Chrome's remote voices are the flaky ones (slow start, silent failure / fall back to the default voice, ignored rate/pitch), so both choices can end up sounding like the same default voice. On-device voices (Samantha, Daniel, Alex, Aaron...) are now strongly preferred; Google voices stay as fallbacks.
- Nothing about gender/persistence was wrong: voice object comes from getVoices() at speak time (now never cached), the profile merge keeps voiceCues.gender, App re-applies it on each render (tests added).
Fixes:
- voices.ts: local voices +12 (was +4), no bonus for Google; candidatesFor() = ordered list (named, same gender, unidentified, other gender only as a last resort with pitch tweak); normLang() (en_US → en-US); voice list is no longer cached; bad-voice memory (localStorage hybrd:badvoices, 3 days; markBadVoices / clearBadVoices); diagnostics helpers (describeVoice, diagLine, diagInfo, setSpeechResult).
- voiceCues.ts: ONE function speakUtterance() talks to speechSynthesis. It sets utterance.voice from the CURRENT list and utterance.lang = that voice's lang; resumes a paused engine; keeps utterances referenced; speaks synchronously when idle (iOS gesture rule) and only cancel()s when something of ours is speaking, then waits 60 ms before speak() (Chrome drops a same-tick cancel+speak); watchdog: error (synthesis-failed...) = retry at once, no 'start' within 1.5 s (2.5 s for online voices) while the engine is idle, or 4 s while it claims to be speaking (only on engines that ever fire 'start') = try the next voice of the SAME gender (max 3), then the browser default; voices that failed are remembered when a later one works; onend/onDone fire exactly once even for engines that never fire 'end'. Guided speech (meditation, lessons) and speakNow (countdown, distance, previews) both use it.
- UI: Settings › Sounds & voice cues › Voice shows "Speaking now", a diagnostics line ("Using: Daniel (UK) (en-GB, on this device) · 12 voices (11 English)"), a result line after each spoken line ("Last spoken: X" / "Couldn't play X (no sound started), so Y spoke instead." / error code) and "Reset voice checks (n skipped)". Compact pickers show the result line only when something went wrong.
- Tests: tools/test-voicefix.ts (46 checks, fake engine that enforces real-engine rules: foreign voice objects throw, same-tick speak after cancel is dropped, paused engine is silent, voices load late, voices that error / stay silent / hang); tools/shoot-voiceguide.mjs extended (Mac Chrome list with Google remote voices and a silent Alex: falls back to Daniel/en-GB, result line shown). test-voiceguide / test-meditate wiring checks updated for speakUtterance; full suite = only the 3 known failures; shoot-meditation / voicecues / confirm regressions pass.
- Previews: /workspace/hybrd-previews/voiceguide-*.png re-shot (new: voiceguide-mac-settings-voice-fallback.png; voiceguide-settings-voice.png shows the diagnostics lines). Backups: /workspace/voiceguide-work/hybrid-fit-app-before-voicefix.tar.gz and /workspace/voiceguide-work/voicefix/.
- Realistic stock iPhone males (Safari exposes them; Siri voices are NOT exposed to the web): Aaron, Arthur, Daniel, Gordon, Rishi (Fred is a novelty voice and is not auto-picked). Some may be "compact" downloads and sound basic; Enhanced/Premium voices from Settings › Accessibility › Spoken Content › Voices sound much better.
- Jose should check: Settings › Sounds & voice cues › Voice: read the "Using:" line for Female and Male, tap Preview each time, and send that text if they still sound the same (voice count, name, lang, local/online, and any "Couldn't play" line).

## Deploy: Build 2026.12.10-voicefix (Female / Male voices on real engines) — live 10 Dec 2026, ~9:52 AM Eastern
- Jose approved deploying. Typecheck + npm run build clean; dist/version.json = 2026.12.10-voicefix (builtAt 14:51:22 UTC = 9:51 AM Eastern).
- Packages: /workspace/hybrd-releases/hybrd-dist-voicefix.zip, /workspace/hybrd-releases/hybrd-source-voicefix.tar.gz (same excludes; made before this deploy entry was appended).
- Clone /workspace/hybrd-deploy/repo: .git backed up to /workspace/hybrd-deploy/git-backup-before-voicefix; mirror scripts (/workspace/meditate-work/) skip any path whose first component is .git.
- source 49a67d9 → 3f199a9 "Build 2026.12.10-voicefix: make Female/Male voices audible on real engines" (9 files, fast-forward). main 2a249c8 → 546b9af, same message (dist at root + README.md + .nojekyll, fast-forward, no force, no PR).
- Pages run 48572988639: success (14:52:13 UTC = 9:52 AM Eastern).
- Live: version.json = 2026.12.10-voicefix. All 294 dist files byte-identical live. Routes 200: /hybrd/, /hybrd/train/, /hybrd/record/, /hybrd/settings/, /hybrd/settings/help/, /hybrd/timers/, /hybrd/train/log/, /hybrd/train/meditate/. /hybrd/help/ and deep dynamic routes (/hybrd/train/meditate/first-breath/) return 404 with the SPA shell (expected). bg-{home,social,record,train,fuel}.mp4: GET 200, Range 206.
- Note: source commit 3f199a9 does not contain this deploy entry (appended afterwards); it stays in the local APP-BUILDER-NOTES.md and will ride the next source push.

## 2026-12-16 — Build 2026.12.16-admin: HYBRD Staff console (LOCAL ONLY — not deployed, nothing pushed, live DB untouched)
- Ask (Jose): staff software to handle misconduct claims, app issues and reports; warn / suspend / terminate rule-breakers; grant the verified checkmark; with a login.
- Console at /hybrd/admin/ (same repo/app; main.tsx renders src/admin/AdminApp.tsx in its own router — no tab bar, no beta gate, noindex). Pages: login, dashboard, queues (misconduct / content reports / app issues, filters), case detail (status, assignee, reply to filer, internal notes, timeline, enforce, remove content), appeals, users (+ verify), user record (history, lift/reinstate), moderation log, staff (owner only). Styles: src/admin.css (tokens only).
- Roles: owner = everything (terminate, reinstate, verify, staff, emails); moderator = cases, notes, appeals, warn, restrict messaging, suspend, lift, remove content. No acting on yourself, moderators can't act on staff, nobody acts on an owner, last owner protected. All enforced in SQL (security definer admin_* RPCs) — the UI just mirrors it.
- Login: Supabase email+password with a separate session key (hybrd-staff-auth); non-staff sessions are signed out immediately; 30-min idle sign-out; access re-checked when the tab regains focus. Local mode (no backend) only: labelled demo accounts owner@demo.hybrd / moderator@demo.hybrd / athlete@demo.hybrd (not staff) — never available on the live build (demo only when isBackendConfigured() is false).
- User side: verified badge (components/VerifiedBadge.tsx) on profile, friends/user rows, comments, notifications, reactions, messages, chat headers, incoming calls; WarningNotice dialog (guideline + "I understand" ack); redesigned suspension screen; new terminated screen (appeal, guidelines, download data, sign out). Entry points: Settings › Help › Get support (Report a problem, File a misconduct claim, My requests at /help/report-problem, /help/misconduct, /help/requests), profile ⋯ and friends menu "File a misconduct claim", chat details, Safety › Reporting page, report-done sheet.
- DB (NOT APPLIED): supabase/migrations/20261216120000_staff_admin_console.sql (also appended to schema.sql as v1.8): staff_members, support_cases, case_meta, case_events, social_profiles.is_verified/verified_at (trigger-protected), moderation_actions.acknowledged_at + new actions, admin_* RPCs, support_submit/support_my_cases, account_ack_warning, admin_bootstrap_owner (service role / SQL editor only). App code tolerates the column being missing until applied.
- Optional edge function supabase/functions/staff-invite (NOT DEPLOYED): owner-only invite by email using the server-side service key; the console falls back to it only if deployed.
- First owner (after approval): Jose signs up in the app + confirms email → apply the migration → SQL editor: select public.admin_bootstrap_owner('<his email>'); → sign in at /hybrd/admin/.
- Tests: tsc clean, build clean, tools/test-admin.ts 87/87, SQL suite incl. tools/sql/test-admin.sql passes (schema run twice, idempotent), tools/shoot-admin.mjs all checks passed. Only the 3 known failures remain (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"). test-voicefix build-tag check now accepts later dated builds.
- Previews: /workspace/hybrd-previews/admin-*.png and app-{badge-profile,badge-friends,help-support,misconduct-claim,report-problem,warning,suspended,terminated}-mobile.png. Backup: /workspace/admin-work/.

## 2026-12-16 — Staff console: database applied to live (Jose approved "Apply the database changes and deploy the staff console live")
- Before: snapshot in /workspace/admin-work/live-before-admin/ (snapshot.json, replaced-functions.sql = live defs of account_status, acct_suspended, appeal_submit, is_moderator, mod_decide_appeal with ACLs, row-counts.json). None of the new objects existed. Migration reviewed: no DROP TABLE/COLUMN, DELETE, TRUNCATE or data rewrites at top level (drops only of its own constraints/trigger/policies; moderation_actions action check replaced by a superset). Also verified locally: pre-admin schema.sql + migration applied twice cleanly.
- Applied ONLY supabase/migrations/20261216120000_staff_admin_console.sql via apply_migration → live version 20261216072436 "staff_admin_console" (~2:24 AM Eastern). schema.sql was NOT run against live. staff-invite edge function NOT deployed. admin_bootstrap_owner NOT run (staff_members = 0 rows).
- Verified: 4 new tables with RLS + staff-only SELECT policies; social_profiles.is_verified/verified_at and moderation_actions.acknowledged_at exist; 38 functions present; anon can execute none of the admin_* / staff functions (only the pure helpers admin_status_of + support_priority, which read no data); admin_bootstrap_owner callable by neither anon nor authenticated; all 52 existing tables' exact row counts unchanged.
- Advisors: new security WARNs = 22 "authenticated can execute SECURITY DEFINER" (by design: the console RPCs, each gated by staff_require / owner check, same pattern as mod_act) + 1 "function_search_path_mutable" on trigger fn social_profiles_protect_verified (not security definer; harmless, could add set search_path later). New performance INFOs = 11 unused indexes (new tables, empty). No other new findings.
- Build change before deploy: the staff demo (sample data + demo accounts) is now compiled in only for preview builds (VITE_ADMIN_DEMO=1 npm run build, vite define __ADMIN_DEMO__). Production dist contains no demo chunk and no demo credentials. Previews/shoot-admin need the preview build.

## Deploy: Build 2026.12.16-admin (HYBRD Staff console) — live 16 Dec 2026, ~2:36 AM Eastern
- Jose approved ("Apply the database changes and deploy the staff console live"). DB migration applied first (entry above). Typecheck + npm run build clean; dist/version.json = 2026.12.16-admin (builtAt 07:34:27 UTC = 2:34 AM Eastern). Production dist: live Supabase URL in config.js, beta gate on, no demo chunk, no demo credentials.
- Tests: all tools/test-*.ts pass except the 3 known (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"); test-admin 87/87; shoot-admin (preview build) all passed; production /admin smoke: login shown, no demo box, no page errors.
- Packages: /workspace/hybrd-releases/hybrd-dist-admin.zip, /workspace/hybrd-releases/hybrd-source-admin.tar.gz.
- .git backed up to /workspace/hybrd-deploy/git-backup-before-admin before mirroring (mirror scripts skip .git by first path component).
- source 3f199a9 → 7edc602, main 546b9af → 8e0f08d, both "Build 2026.12.16-admin: HYBRD Staff console (/admin), verified badge, support/claims, warn/terminate" (fast-forward, no force, no PR).
- Pages run 49745129798: success (07:35:54 UTC = 2:35 AM Eastern).
- Live: version.json = 2026.12.16-admin; all 308 dist files byte-identical; routes 200: /hybrd/, /train/, /record/, /settings/, /settings/help/, /timers/, /train/log/, /train/meditate/, /admin/, /help/misconduct/, /help/report-problem/, /help/requests/. /hybrd/help/, /admin/users/ and other deep dynamic routes return 404 with the SPA shell (expected). media/bg-{home,social,record,train,fuel}.mp4: 200, Range 206. Live /hybrd/admin/ renders the staff login with no demo box.
- Next for Jose: confirm his owner email; then run in the SQL editor: select public.admin_bootstrap_owner('<email>'); then sign in at /hybrd/admin/. Refresh / Cmd+Shift+R.
- Note: source commit 7edc602 contains the DB-applied entry but not this deploy entry (appended afterwards).

- 2026-12-16 2:53 AM ET: Owner bootstrap ran on live Supabase hybrd-beta: select public.admin_bootstrap_owner('jm.cruz6@me.com'); succeeded (returned user id cc2731e6-1711-43c1-a013-d758864a521b). staff_members now has exactly 1 row: that user, role owner (Jose confirmed this email). The function also logged one moderation_actions row (staff_add, bootstrap). admin_bootstrap_owner remains executable only by postgres/service_role. Live /hybrd/admin/ 200, version.json build 2026.12.16-admin. No deploy or other data changes.

## 2026-12-16 3:45 AM ET — Verified check on the Me profile header (local only, NOT deployed)
- Ask (Jose, t50u): show the verified check next to the user's profile too, so people opening a profile can see the person is verified. Screenshot = Me page; header had no badge although jm.cruz6@me.com is verified.
- Cause: the Me header (ProfilePhotoCard in src/components/Avatar.tsx) never rendered the badge. The social profile page (/social/profile and /social/profile?u=<handle>, used for both your own and other people's profiles) already shows <Verified p={p} size={22} /> next to the name (src/pages/Social.tsx). No other profile pages/sheets exist.
- Change: src/components/Avatar.tsx only. ProfilePhotoCard reads the signed-in person's social profile via useSocial().me (which carries `verified`, loaded from social_profiles.is_verified by SupabaseSocial) and renders <Verified p={socialMe} size={22} /> right after the name line (profile.name || 'Your profile'), same size/style as the social profile header. Nothing shows for unverified people or when there is no social profile (Local mode without demo). The gold line above is the email / "Local mode" label, so the badge goes on the name line below it.
- Tests: tsc clean, npm run build clean. tools/test-admin.ts 87/87, test-social, test-messages, test-gallery and all other suites pass; only the 3 known failures (test-legal + test-safety theme tokens, test-share "/a opens without onboarding").
- Previews (demo mode, local-mode copy of dist in /workspace/profile-verified-work/preview-dist; demo "me" marked verified in the browser's local demo data only): /workspace/hybrd-previews/profile-verified-{me,me-unverified,social-own,other-leo,other-maya-unverified}-{phone,phone-light,desktop}.png. Backup: /workspace/profile-verified-work/pre-profile-verified-backup.tgz.
- Not deployed, not pushed, no live DB writes, no verified status changed.

## Deploy: Build 2026.12.16-profilebadge (verified check on the Me profile header) — live 16 Dec 2026, ~3:44 AM ET
- Jose approved ("Deploy live now", Dec 16, 3:39 AM ET). Change: src/components/Avatar.tsx shows <Verified p={socialMe} size={22} /> right after the name on the Me page profile header (see previous entry).
- Build label APP_BUILD 2026.12.16-admin → 2026.12.16-profilebadge (src/lib/version.ts; version.json and Settings read it). tools/test-admin.ts build-label check relaxed to accept the admin build or a later dated build (same pattern as earlier build-tag checks).
- Typecheck + production npm run build clean (no VITE_ADMIN_DEMO); no admin demo credentials or demo chunk in dist; beta gate on, live Supabase config unchanged. Tests: only the 3 known failures (test-legal + test-safety theme tokens, test-share "/a opens without onboarding").
- Packages: /workspace/hybrd-releases/hybrd-dist-profilebadge.zip (308 files, identical to dist), /workspace/hybrd-releases/hybrd-source-profilebadge.tar.gz (excludes node_modules, dist, screenshots, .env except .env.example, tools/usda).
- .git backed up to /workspace/hybrd-deploy/git-backup-before-profilebadge. Mirror script /workspace/profile-verified-work/mirror.py protects .git by first path component; .git verified present after both mirrors. The main mirror removed README.md (not in dist); it was restored from git before committing.
- source 7edc602 → 53b423e, main 8e0f08d → 6c02da1, both "Build 2026.12.16-profilebadge: verified check next to the name on the Me profile header" (fast-forward, no force, no PR).
- Pages run 49756155646: success (08:43:52 UTC = 3:43 AM ET).
- Live: version.json = 2026.12.16-profilebadge; all 308 dist files byte-identical. Routes 200: /hybrd/, /me/, /admin/, /help/misconduct/, /help/report-problem/, /help/requests/, /settings/help/, /social/profile/, /train/, /record/, /settings/, /timers/, /train/log/, /train/meditate/, /legal/, /a/. /admin/users/ and /help/nonexistent/ return 404 with the SPA shell (expected). All 6 media/*.mp4: 200, Range 206. Live assets/index-BdtCMaqy.js contains the Me header h2 with the badge (size 22).
- No database changes, no verified status changed. Remind Jose to refresh / Cmd+Shift+R.

## 2026-12-16 ~4:55 AM ET — HYBRD Staff › Code: owner-only source browser + editor behind its own lock (local only, NOT deployed, migration NOT applied)
- Ask (Jose, t51u): a section in HYBRD Staff where the owner can see the entire app code and make changes, with a username + password lock to open it and to make changes.
- Backup before changes: /workspace/code-section-work/pre-code-section-backup.tgz (source without node_modules/dist/screenshots/.env/tools/usda).
- Route /admin/code, nav "Code" (owner: true; can(role,'code') owner-only; moderators get "Owners only" and no nav item). Files: src/admin/code.tsx (UI), codeEditor.tsx (CodeMirror 6, lazy), codeCore.ts (pure helpers: lock rules, diff/patch/export, tree/search), codeDemo.ts (preview-only demo, mirrors DB rules), api.ts (CodeBackend + LiveCode → code_* RPCs), demo.ts (DemoAdmin.code), core.ts ('code' perm, codeErrorText), AdminApp.tsx (route/nav/demo storage), components/Icon.tsx (code, folder), src/admin-code.css, src/admin/virtual-source.d.ts. New deps: codemirror 6 + lang packages (@codemirror/*, @lezer/highlight).
- Source snapshot: tools/source-bundle.mjs (vite plugin, virtual:hybrd-source) emits dist/code/hybrd-source-<hash>.json at build time (~5.5 MB, ~1.6 MB gzip): allowlist src/, supabase/, public/ (text only; media/data listed as assets), tools/*.ts|mjs|sh|py + tools/sql/*.sql, root index.html/package.json/vite.config.ts/tsconfig.json/README.md/SETUP.md. Left out: dot files/.env*, node_modules/dist/build/out/coverage/target/screenshots/usda, keys/certs, public/config.js, demo.ts/codeDemo.ts, APP-BUILDER-NOTES.md, package-lock.json, any file whose contents match token/JWT/private-key/hard-coded-secret patterns, and any file with demo logins (test-admin.ts, shoot-admin.mjs, shoot-code.mjs, test-code.ts). Fetched only after unlock; never precached (workbox globIgnores code/** and assets/codeEditor-*.js). Repo is public, so the snapshot reveals nothing new — the lock protects editing/drafts, not secrecy.
- Lock (server-side): migration supabase/migrations/20261216150000_owner_code_section.sql (also appended to supabase/schema.sql; SETUP.md §18). Tables code_lock (single row, username + bcrypt hash via extensions.crypt/gen_salt('bf',10)), code_lock_attempts, code_sessions (sha256 of token only), code_drafts; RLS on, no policies, revoked from anon/authenticated. SECURITY DEFINER RPCs all start with staff_require(true) (owner only): code_lock_status, code_lock_setup (first time only, by the owner in the console), code_unlock, code_relock, code_lock_change, code_drafts_list, code_draft_get, code_draft_save, code_draft_revert. Save/revert/change need the session token AND username+password again. Rate limit: 5 fails/15 min per owner → 15 min; 10 fails/15 min from anyone → everyone 15 min; 15 fails/24 h → 1 h; failures persist because verify returns {ok:false} instead of raising. Session: 10 min idle, 60 min max, one per owner (new unlock ends the old), client relocks on leaving Code / reload / 2+ min in background / Lock now. SQL-editor only: code_lock_reset(), code_drafts_mark_deployed(uuid[]). Nothing in the client bundle holds lock credentials.
- Drafts: each save = a code_drafts row (path, base sha + build, content, sha256, note, author, time; status draft/reverted/deployed). History visible in Code › Drafts (who/when/which file), revert keeps the row marked Reverted. Download one file, all open drafts as JSON, or a git-style .patch. tools/apply-code-drafts.mjs <export.json> (dry run; --write; --force for conflicts) applies them to the source before a normal approved deploy, then prints the mark-deployed SQL.
- Tests: tsc -b clean; tools/test-code.ts 81/81 (new); test-admin 87/87; all other tools/test-*.ts pass except the 3 known (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"); SQL harness (embedded PG17 at /tmp/pgtest, schema.sql twice) passes incl. new tools/sql/test-code.sql 84 checks; shoot-admin all passed; new tools/shoot-code.mjs 78 checks passed (preview build).
- Previews (demo, VITE_ADMIN_DEMO=1 preview build, local-mode copy at /workspace/code-section-work/preview-dist): /workspace/hybrd-previews/code-{setup,browser,browser-welcome,search,editor,changes,save,saved,draft-view,drafts,revert,lock,moderator}-{desktop,phone}.png (welcome + moderator desktop only).
- dist/ rebuilt as a PRODUCTION build afterwards (no demo chunk/creds; still labelled 2026.12.16-profilebadge, 314 files). Not deployed, not pushed, live DB untouched (live migrations still end at 20261216072436 staff_admin_console).
- To go live (after Jose approves): apply ONLY 20261216150000_owner_code_section.sql to hybrd-beta, bump APP_BUILD, build, deploy as usual; Jose then opens Staff › Code and sets the lock username/password himself.


## Deploy: Build 2026.12.16-code (HYBRD Staff › Code, owner-only source browser + drafts behind its own lock) — live 16 Dec 2026, ~5:05 AM ET
- Jose approved ("Apply database changes and deploy live", Dec 16, 4:58 AM ET).
- DB: snapshot before in /workspace/code-section-work/live-before-code/ (migrations.json, tables.json, row-counts.json, functions.json, row-counts-after.json). Applied ONLY supabase/migrations/20261216150000_owner_code_section.sql via apply_migration → live version 20261216095925 "owner_code_section" (~4:59 AM ET). Success.
- Verified: code_lock, code_lock_attempts, code_sessions, code_drafts exist, RLS on, 0 policies, no SELECT for anon/authenticated, all 0 rows (no lock set — Jose sets it in the console). 17 new code_* functions; anon cannot execute any; internal helpers + code_lock_reset + code_drafts_mark_deployed not executable by authenticated. Simulated calls: anon → permission denied; non-staff account → not_staff; owner → status/unlock reachable (unlock reports not set), draft/list calls → code_locked without a session. All 56 existing tables' row counts unchanged; all 170 existing functions' definitions + ACLs unchanged. Advisors: new INFO "RLS enabled no policy" ×4 (by design) and the usual "authenticated can execute SECURITY DEFINER" for the 9 owner RPCs (each gated by staff_require(true)).
- Build: APP_BUILD 2026.12.16-profilebadge → 2026.12.16-code. tsc -b clean; production npm run build (no VITE_ADMIN_DEMO) clean; dist 314 files; no demo staff logins or demo chunks in dist; beta gate on. Tests: only the 3 known failures (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"); test-admin 87/87; test-code 81/81.
- Source bundle dist/code/hybrd-source-e1312d2ff67c.json: 343 files + 22 assets listed, 9 hidden (.nojekyll, public/config.js, demo.ts, codeDemo.ts, shoot-admin.mjs, shoot-code.mjs, test-admin.ts, test-code.ts, test-calls-webrtc.mjs). Scan: no .env paths, no config.js, no JWT/sb_secret/GitHub/Stripe/AWS/Google/Slack tokens, no private keys, no hard-coded secrets, no DB URLs with passwords, no demo logins.
- Packages: /workspace/hybrd-releases/hybrd-dist-code.zip (314 files, identical to dist), /workspace/hybrd-releases/hybrd-source-code.tar.gz (excludes node_modules, dist, screenshots, .env except .env.example, tools/usda).
- .git backed up to /workspace/hybrd-deploy/git-backup-before-code. Mirrored with /workspace/profile-verified-work/mirror.py (.git protected); .git present after both mirrors. README.md restored on main after the dist mirror; .nojekyll present.
- source a30fb5c → dabe919, main 6c02da1 → 341e5b7, both "Build 2026.12.16-code: HYBRD Staff > Code, owner-only source browser + draft edits behind its own lock" (fast-forward, no force, no PR).
- Pages run 49770407826: success (10:04:56 UTC = 5:04 AM ET).
- Live: version.json = 2026.12.16-code; all 314 dist files byte-identical, including code/hybrd-source-e1312d2ff67c.json (200). Routes 200: /hybrd/, /admin/, /help/misconduct/, /help/report-problem/, /help/requests/, /settings/help/, /me/, /legal/, /train/, /record/, /settings/. /admin/code/ and /admin/users/ return 404 with the SPA shell (expected for deep routes; the app routes them client-side). All 6 media/*.mp4: 200, Range 206.
- No verified status, staff roles or other data changed. Next for Jose: open https://cryp2x1.github.io/hybrd/admin/, sign in, go to Code, set the lock username + password (Cmd+Shift+R if the old build shows).


## 2026-12-16 ~5:30 AM ET — HYBRD Staff › Code: password eye button did not reveal the typed password on iPhone (fix, local only, NOT deployed)
- Report (Jose, Dec 16 5:13 AM ET, iPhone, live build 2026.12.16-code, Code lock setup): "On this section it's not allowing me to see the password I just typed in". Screenshot: LOCK PASSWORD shows dots but its eye is the slashed eye (= show state); confirm field dots with open eye; all inputs pale yellow (iOS autofill highlight).
- Backup before edits: /workspace/code-section-work/pwfix/pre-pwfix-backup.tgz.
- Reproduction: Playwright WebKit 1.66 with iPhone emulation + touch taps, and desktop Chrome. In both, the old code DID reveal the typed password (type became text, -webkit-text-security none), and one tap produced one click; the <label> wrapping the eye did not double-toggle. So the iPhone-only failure was not reproduced on the box.
- Likely cause (not proven on a real iPhone): the eye switched one input between type=password and type=text. WebKit notes (bug 327302, Oct 2026) say iOS can keep secure text entry on a field that has been a password field after its type changes, which would leave dots while the icon flips to "shown". Also found: password inputs inherited 12px uppercase-style sizing from `.field > span` (the .adm-pw wrapper), while the username stayed 15px.
- Fix (src/admin/code.tsx PwField, used by setup lock password + confirm, unlock, save/revert re-auth, change-lock current/new/confirm): hidden state renders a type=password input; shown state renders a separate type=text input that was never a password field (keyed swap, same value). Eye button moved out of the <label> (label is now <label htmlFor> for the label text only). Focus + caret restored if the field was focused. aria-pressed added. src/admin-code.css: label text keeps its style, password inputs 15px, .code-pw-shown { -webkit-text-security: none }. No password logged or stored; lock rules unchanged.
- Not changed: the staff sign-in password eye in src/admin/AdminApp.tsx uses the same type-switch pattern (not reported).
- Checks: tsc -b clean; all tools/test-*.ts pass except the 3 known (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"); test-admin 87/87; test-code 81/81; shoot-code 78 checks passed; shoot-admin all passed (preview build). New /workspace/code-section-work/pwfix/shoot.mjs: all passed on WebKit iPhone emulation and desktop Chrome for setup both fields, unlock, change-lock (3 password fields), save re-auth: show, typing while shown, hide again, submit/unlock/save work.
- Screenshots (demo preview, fake password Fake-Preview-Pass-2026): /workspace/hybrd-previews/code-pw-show-{setup-code-pass,setup-code-pass2,setup-hidden-again,unlock,change-lock,save-reauth}-{phone,desktop}.png.
- dist/ rebuilt as production (no demo), still labelled 2026.12.16-code. Not deployed, not pushed, live DB untouched; live code_lock still not set by Jose.

## Deploy: Build 2026.12.16-pwfix (Code lock password eye fix for iPhone) — live 16 Dec 2026, ~5:40 AM ET
- Jose approved "Deploy live now" (Dec 16, 5:36 AM ET). Only the Code password eye fix went out; the staff sign-in eye in src/admin/AdminApp.tsx was not changed.
- Build: APP_BUILD 2026.12.16-code → 2026.12.16-pwfix. tsc -b clean; production npm run build (no VITE_ADMIN_DEMO) clean; dist 314 files; no demo staff logins in dist. Tests: only the 3 known failures (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"); all others pass.
- Source bundle dist/code/hybrd-source-59e702a4e7c3.json: 343 files + 22 assets, 9 hidden; contains the fix; no JWT/GitHub/private keys/demo logins (sb_secret hits are only the scanner regexes in tools).
- Packages: /workspace/hybrd-releases/hybrd-dist-pwfix.zip (314 files), /workspace/hybrd-releases/hybrd-source-pwfix.tar.gz (excludes node_modules, dist, screenshots, .env except .env.example, tools/usda).
- .git backed up to /workspace/hybrd-deploy/git-backup-before-pwfix. Mirrored with /workspace/profile-verified-work/mirror.py; .git present. README.md and .nojekyll kept on main.
- Source dabe919 → f9987cd, main 341e5b7 → 8d96819 (fast-forward, no force, no PR). The source push also carried the earlier local-only notes (Code deploy entry + pwfix local note).
- Pages run 49777264080: success (10:40:12 UTC = 5:40 AM ET).
- Live: version.json = 2026.12.16-pwfix; 314/314 dist files byte-identical; /hybrd/ and /hybrd/admin/ 200; /hybrd/admin/code/ 404 with SPA shell (expected); source bundle 200 (build pwfix, 343 files); live assets/code-BoTsglOz.js contains the fix; all 6 media/*.mp4 200 and Range 206.
- No database writes; Code lock not set or changed. Jose: refresh / Cmd+Shift+R, try the eye on the iPhone, then set the Code lock.

## Local fix: desktop sidebar "Log a workout" cut off on short Mac windows (16 Dec 2026, ~9:45 AM ET) — not deployed
- Jose (9:22 AM ET): on Home on his MacBook Air, the sidebar "Log a workout" button and what is below it were cut off at the bottom of the browser window.
- Cause: the desktop sidebar (.side-nav, ≥960px) is position: sticky with height 100vh and overflow visible. Its content needed about 1026px of height (14 nav links + Settings + Me + Log a workout + footer). The footer legal links inherited the nav-row style (.side-nav a: flex, 11px padding), so Terms / Privacy / Consumer Health Data / Legal stacked into 3 tall rows and the footer alone was 171px. Below about 1026px of window height the bottom was clipped, and because the sidebar is sticky, scrolling the page never brought it into view. Before: at 1440x760 the button sat at y 803–851 (fully hidden); at 1440x900 the button showed but the footer legal links were cut.
- Fix (src/styles.css only): sidebar is now its own scroll area (overflow-y: auto, 100dvh, thin scrollbar, overscroll-behavior: contain). Sidebar legal links are small inline links again. Shorter windows get tighter spacing: max-height 1040px, 800px and 660px steps (less padding and gaps, slightly smaller logo).
- Result: Log a workout + Local mode + legal links fully visible without scrolling at 1920x1080, 1512x820, 1440x900, 1440x800, 1440x760, 1440x700, 1280x720, 1280x600, 1024x640, in every section (Home, Social, Messages, Coach, Train, Challenges, Record, Timers, Fuel, Mind, Burn, Progress, Settings, Me, Score, Log). At 1280x560 the footer is just below the edge, and scrolling the sidebar reaches it. Dark theme checked too.
- Phones (390x844, 393x852, 430x932, 412x915, 360x780): bottom nav unchanged, content ends above it. Record on phones is a full-screen map with the bottom nav hidden, same as before.
- Found, not changed (also there before this fix): at 1280px wide, Home (and Burn at 1024) is wider than the window (scrollWidth 1351), so the right edge (Messages button, avatar) is clipped. Settings list on short desktop windows scrolls inside its own panel.
- Checks: tsc -b clean; all tools/test-*.ts pass except the 3 known failures (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"). APP_BUILD unchanged (2026.12.16-pwfix). dist/ not rebuilt.
- Backup: /workspace/hybrd-work/sidebar/backup-before/ (styles.css, App.tsx, APP-BUILDER-NOTES.md). Previews: /workspace/hybrd-previews/sidebar-*.png.

## Local fix: right edge of Home (and Burn) cut off on Mac laptop widths (16 Dec 2026, ~10:15 AM ET), not deployed
- Follow-up: Jose's MacBook Air photo of Home also showed the right side cut off: coach banner, Hybrid Score card, a yellow card at the far right, streak and Fuel cards, plus the Messages button and avatar.
- Cause: the desktop shell grid was `grid-template-columns: 248px 1fr`. A `1fr` track cannot shrink below the minimum width of its content, and `.main` had `min-width: auto`. On Home, the two-column `.desk-grid` (`1.1fr 1fr`, also with auto minimums) could not shrink below about 1023px, because of nowrap text (Suggested next row titles/subtitles, pillar details, steps breakdown). So `.main` stayed 1103px wide and the page was 1351px wide at any window under about 1351px. At 1280 and 1024 the right ~70–330px ran off the edge. Burn had the same problem at 1024 (page 1074px).
- Fix (src/styles.css only; sidebar fix kept): shell column `248px minmax(0, 1fr)`, `.main { min-width: 0 }`, `.desk-grid` / `.desk-grid3` tracks `minmax(0, …)` with `min-width: 0` on their children. Inside the cards: `.pillars` track `minmax(0, 1fr)`, pillar details wrap instead of staying on one line, `.grid3`, `.burn-parts`, `.steps-break` use shrinkable tracks. When a hero card gets narrow, the score ring moves above the bars (container queries: Home/score hero at card width 520px or less, Burn hero at 480px or less), so nothing spills into the next column. No overflow: hidden was added to hide content.
- Checked, 16 sections (Home, Social, Messages, Coach, Train, Challenges, Record, Timers, Fuel, Mind, Burn, Progress, Settings, Me, Score, Log) at 1024x640, 1024x768, 1280x720, 1280x800, 1366x768, 1440x900, 1512x982, 1920x1080: no horizontal overflow in any section or size (before: Home at 1024 and 1280, Burn at 1024). Sidebar Log a workout and the footer links are fully visible at all of these. 24 sub-pages at 1024, 1280, 1366, 1440: no horizontal overflow. Phones 390x844, 393x852, 430x932, 412x915, 360x780: no overflow, bottom nav unchanged.
- Layout changes to know about: at 1024 wide, Home stacks the score ring above the pillar bars. Burn's ring sits above its stats at 1024 and 1280 (side by side from about 1366/1440 up, as before). At 1024 some list subtitles (Me settings rows, Home Suggested next / Recent, Burn rows) end in "…" because the columns are narrower. The row titles stay readable.
- Checks: tsc -b clean; all tools/test-*.ts pass except the 3 known failures (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"). APP_BUILD unchanged (2026.12.16-pwfix). dist/ not rebuilt.
- Backup before this change: /workspace/hybrd-work/sidebar/backup-before-fit/styles.css. Previews: /workspace/hybrd-previews/sidebar-fit-*.png.

## Deploy: Build 2026.12.16-macfit (Mac layout fix: sidebar Log a workout on short windows + right edge of Home and Burn), live 16 Dec 2026, ~11:36 AM ET
- Jose approved "Deploy live now" at 11:33 AM ET on 16 Dec 2026.
- Pre-deploy check vs last deployed source (origin/source d2455cb): only src/styles.css and appended APP-BUILDER-NOTES.md differed (plus tools/usda, which is never shipped). Notes prefix identical (append only).
- Build: APP_BUILD 2026.12.16-pwfix → 2026.12.16-macfit. tsc -b clean; production npm run build (no VITE_ADMIN_DEMO) clean; dist 314 files. Built CSS vs pwfix dist CSS differs only by the sidebar and minmax(0, ...) layout rules; built JS differs only by hashed file names, the build stamp and the source-bundle reference.
- Packages: /workspace/hybrd-releases/hybrd-dist-macfit.zip (314 files), /workspace/hybrd-releases/hybrd-source-macfit.tar.gz (excludes node_modules, dist, screenshots, .env except .env.example, tools/usda; no dist inside).
- .git backed up to /workspace/hybrd-deploy/git-backup-before-macfit. Mirrored with /workspace/profile-verified-work/mirror.py; .git present. The main mirror removed README.md; restored. .nojekyll kept.
- Source d2455cb → e8943e8, main 8d96819 → c0123ef (fast-forward, no force, no PR).
- Pages run 49848033367: success (16:35:41–16:36:09 UTC = 11:35–11:36 AM ET).
- Live: version.json = {"version":"1.6.0","build":"2026.12.16-macfit","builtAt":"2026-12-16T16:34:17.733Z"}; 314/314 dist files byte-identical; /hybrd/, /hybrd/admin/, train, fuel, record, social, messages, burn, score, me, settings, legal, a: 200; /hybrd/admin/code/, /hybrd/code/, unknown route: 404 with SPA shell (expected); all 6 media/*.mp4 200 and Range 206; live assets/index-DO2mhtbU.css identical to dist and contains the sidebar scroll rule (100dvh, overflow hidden auto), 248px minmax(0, 1fr) shell, minmax(0, ...) desk-grid, max-height 1040/800/660px steps and container queries.
- Jose: refresh / Cmd+Shift+R on the Mac.

## Local feature: Help Center chat and staff Help tickets (16 Dec 2026, ~2:50 PM ET), not deployed
- Jose (1:07 PM ET): add a Help Center chat users can find anywhere in the app, to talk with HYBRD Staff. Each chat gets a claim ticket number. Add a staff section that stores the ticket numbers so each case can be opened and handled individually.
- User side: Help button in the phone top bar (question mark) and on desktop next to Messages, plus a Help link in the desktop sidebar footer beside Local mode. Panel "Chat with HYBRD Staff": start a new chat, pick a topic, write a message. Each new chat gets a ticket number HYB-000001, HYB-000002, ... Users see their tickets with status and staff replies. Internal staff notes are not shown to the user. The Help button shows a dot when staff replies.
- Staff side: HYBRD Staff › Help tickets lists every ticket number, with filters (Active, Open, In progress, Resolved, Closed, All), assigned-to-me, and search by ticket number or word. Opening a ticket shows the conversation, reply, internal note, status (Open, In progress, Resolved, Closed), and assignment.
- Database: supabase/migrations/20261216180000_help_center.sql. Ticket numbers come from public.help_ticket_seq. RLS: users see only their own tickets and non-internal messages; staff see all. NOT applied to live Supabase. Live check at ~2:50 PM ET: public.help_tickets does not exist (PGRST205).
- Local preview runs in demo/local mode, so the panel shows "Local mode: chats are saved on this device only." The live site config.js is connected to Supabase project mlewgbvdwkvmajsigphz, so live help chats need the migration applied.
- tsc -b clean. APP_BUILD unchanged (2026.12.16-macfit). Nothing pushed.
- Previews: /workspace/hybrd-previews/help-*.png.

## Deploy: Build 2026.12.16-help (Help Center chat with ticket numbers + HYBRD Staff Help tickets), live 16 Dec 2026, ~8:27 PM ET
- Jose approved "Apply database changes and deploy live" on 16 Dec 2026, ~8:23 PM ET.
- Database: migration help_center (supabase/migrations/20261216180000_help_center.sql) applied to live Supabase hybrd-beta (mlewgbvdwkvmajsigphz), recorded as version 20261217012355 (01:23:55 UTC = 8:23 PM ET). Verified: public.help_tickets and public.help_messages exist with RLS on; sequence public.help_ticket_seq exists (unused, 0 tickets); policies help_tickets_select_own_or_staff and help_messages_select_own_or_staff (SELECT, authenticated); 12 help functions (help_open, help_send, help_my_tickets, help_ticket_thread, help_mark_read, help_status_label, help_parse_number, admin_help_tickets, admin_help_ticket, admin_help_reply, admin_help_update, admin_help_counts), all with search_path fixed, none executable by anon. Tables: no anon/authenticated table-level grants; authenticated has column-level SELECT only.
- Anon REST: /rest/v1/help_tickets and help_messages now return 401 permission denied (42501) instead of PGRST205; RPCs help_my_tickets, admin_help_counts, help_open return 401 for anon (a missing RPC returns 404).
- Security advisors: before → after: rls_enabled_no_policy 5 → 5, function_search_path_mutable 6 → 6 (none are help functions), anon_security_definer_function_executable 47 → 47, authenticated_security_definer_function_executable 131 → 141 (the 10 new help SECURITY DEFINER RPCs, intentional: the app calls them as signed-in users and each checks auth.uid() or staff_require()), leaked password protection 1 → 1. No fixes needed.
- Build: APP_BUILD 2026.12.16-macfit → 2026.12.16-help. tsc -b clean; 32 tools/test-*.ts: only the 3 known failures (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"); test-help 71/71. Production npm run build (no VITE_ADMIN_DEMO) clean; dist 317 files.
- Packages: /workspace/hybrd-releases/hybrd-dist-help.zip (317 files), /workspace/hybrd-releases/hybrd-source-help.tar.gz (419 entries; excludes node_modules, dist, screenshots, .env* except .env.example, tools/usda).
- .git backed up to /workspace/hybrd-deploy/git-backup-before-help. Mirrored with /workspace/hybrd-work/helpcenter-deploy/mirror.py (.git protected by first path component). README.md and .nojekyll kept on main.
- Source e8943e8 → 3bd1445, main c0123ef → ed8346e (fast-forward, no force, no PR).
- Pages run 49950694175: success (01:27:03–01:27:30 UTC = 8:27 PM ET).
- Live: version.json = {"version":"1.6.0","build":"2026.12.16-help","builtAt":"2026-12-17T01:25:37.030Z"}; 317/317 dist files byte-identical; /hybrd/, admin/, train/, fuel/, record/, social/, messages/, burn/, score/, me/, settings/, legal/, a/, help/requests/, help/report-problem/, help/misconduct/: 200; /hybrd/help/, admin/help/, code/, admin/code/, unknown route: 404 with SPA shell (expected, no static copy); all 6 media/*.mp4 200 and Range 206. Live config.js points at mlewgbvdwkvmajsigphz.
- Live headless check: a fresh browser lands on the invite-only beta gate, so the Help panel could not be opened without an invite code or an account; none was used and no accounts were created. Screenshots of the gate: /workspace/hybrd-previews/help-live-phone.png, help-live-mac.png. Signed-in ticket creation was not exercised live (it would create a real ticket).
- Source branch does not include this deploy entry (it was appended after the source push).
- Jose: refresh / Cmd+Shift+R.

## 16 Dec 2026, ~10:25 PM ET — Profile pictures in Help chat and Messages (local, not deployed)
- Jose [t55u]: small profile picture next to the user's name in the Help chat and regular messages, Messenger style.
- New src/components/ChatAvatar.tsx: 28 px round chat avatar (photo, else initials; HYBRD Staff = the app mark public/icons/icon.svg). Own picture = Friends & Stories profile photo, else the private Me profile photo, else initials.
- Help Center chat (user side, HelpPanel.tsx + help.css): member avatar on the right of own bubbles, HYBRD mark on the left of staff bubbles, shown once on the last message of a run; own name label added above the first message of a run.
- Staff Help tickets case (admin/help.tsx + admin-help.css): member avatar left, HYBRD mark right for staff replies and internal notes. Live staff view gets the member photo path from new migration supabase/migrations/20261217010000_help_chat_avatars.sql (also appended to schema.sql): admin_help_ticket adds user.avatar_path (social profile photo copy) and staff may sign those avatar files only. NOT applied to live Supabase. Until applied, staff see initials.
- Messages (components/Messages.tsx): 1:1 chats now show the other person's avatar beside the last bubble of each run (groups already did). Own messages show no avatar, as in Messenger.
- Fix: staff ticket page on phones was wider than the screen (grid column grew to content); .adm-split uses minmax(0,1fr) under 980 px.
- Checks: tsc -b clean; tools/test-*.ts only the 3 known failures; local SQL harness incl. tools/sql/test-help-avatars.sql (11 checks) passed (/workspace/hybrd-work/avatars/sqltest.log). APP_BUILD unchanged. Backup: /workspace/hybrd-work/avatars/backup-before/. Previews: /workspace/hybrd-previews/avatars-*.png. Nothing deployed or pushed.

## Deploy: Build 2026.12.16-avatars (profile pictures in Help chat, staff Help tickets and Messages), live 16 Dec 2026, ~11:02 PM ET
- Jose approved "Apply database change and deploy live" (16 Dec 2026, evening ET).
- Database: migration help_chat_avatars (supabase/migrations/20261217010000_help_chat_avatars.sql) applied to live Supabase mlewgbvdwkvmajsigphz, recorded as version 20261217035919 (03:59:19 UTC = 10:59 PM ET). Verified: admin_help_ticket returns user.avatar_path; storage policy social_media_select_staff_avatars exists; anon cannot execute admin_help_ticket or help_staff_can_view_avatar; authenticated can. Live now has 1 help ticket and 1 profile with a profile photo.
- Advisors (security): one new WARN, authenticated can execute SECURITY DEFINER help_staff_can_view_avatar. Left as is: the storage policy runs as the signed-in user and must be able to call it; it only returns true/false and is false for non-staff. No other changes (200 → 201 findings).
- Checks: tsc -b clean; tools/test-*.ts only the 3 known failures; production npm run build without VITE_ADMIN_DEMO (no demo staff accounts in dist). Packages: /workspace/hybrd-releases/hybrd-dist-avatars.zip, hybrd-source-avatars.tar.gz (exclusions verified).
- Pushes: source 3bd1445 → be4d5af; main ed8346e → 4e18ff8 (fast-forward). .git backup: /workspace/hybrd-deploy/git-backup-before-avatars.
- Pages run 49972353672: success (04:01:45–04:02:15 UTC = 11:01–11:02 PM ET).
- Live: version.json build 2026.12.16-avatars; 318/318 dist files byte-identical; main routes 200; 6 media mp4 200 and Range 206; config.js points at mlewgbvdwkvmajsigphz.
- Jose: refresh / Cmd+Shift+R, check Settings shows Build 2026.12.16-avatars.

## Local, not deployed: Back / Forward in HYBRD Staff › Code (Dec 16, 2026, ~11:55 PM ET)
- Jose [t56u]: add a back button at the top-left of the Code file viewer, and make it easy to go back and forward.
- src/admin/code.tsx: Back (arrow + "Back") and Forward (arrow) pill buttons at the left of the file viewer header, next to the path (also on asset views and "Not in this build"). Icon-only on phones (<=640px). On the overview, the pair appears only after going Back (desktop: top of the overview panel; phone: top of the file list), with Back disabled and Forward enabled.
- History: each Code view is a browser history entry tagged in history.state (hybrdCode {sid, i, e}); the URL never changes. The buttons call history.back()/forward(), so the browser buttons, the Mac trackpad swipe, the phone back swipe and Alt+Left / Alt+Right (ignored while typing in the editor or inputs) all behave the same. Opening a new file after going Back clears Forward. Back from the overview leaves Code as before. Stays inside /admin/code and never re-locks Code.
- Fix during testing: a popstate listener added inside an effect that re-ran every render missed the event when going back from one file straight to another file (the router re-renders on popstate). The listener is now registered once for the life of the workspace (capture phase) and calls the latest handler through a ref.
- Unsaved edits: Back/Forward (buttons or browser) while editing with unsaved changes first returns to the current entry, then shows the existing "Discard your unsaved edits?" dialog. Cancel keeps the edits; Discard moves.
- The old phone-only "‹ Files" button is replaced by Back.
- Checks: tsc -b clean; 32 tools/test-*.ts: only the 3 known failures (test-legal, test-safety theme tokens; test-share "/a opens without onboarding"). APP_BUILD unchanged (2026.12.16-avatars). Backup: /workspace/hybrd-work/codenav/backup-before/.
- Previews (demo preview build, local mode): /workspace/hybrd-previews/codenav-overview-desktop-dark.png, codenav-file-desktop-dark.png, codenav-after-back-desktop-dark.png, codenav-file-desktop-light-1280.png, codenav-after-back-desktop-light-1280.png, codenav-file-phone-dark.png, codenav-after-back-phone-dark.png, codenav-file-phone-light.png, codenav-after-back-phone-light.png, codenav-unsaved-guard-desktop-dark.png.
- Not deployed, nothing pushed, live Supabase untouched. Waiting for Jose's review.

## Deploy: Build 2026.12.16-codenav (Back and Forward in HYBRD Staff › Code), live 16 Dec 2026, ~11:55 PM ET
- Jose approved "Deploy live now" (frontend only, no database changes).
- Build: APP_BUILD 2026.12.16-avatars → 2026.12.16-codenav. tsc -b clean; 32 tools/test-*.ts: only the 3 known failures (test-legal + test-safety theme tokens, test-share "/a opens without onboarding"); production npm run build without VITE_ADMIN_DEMO (no demo staff accounts or demo chunk in dist); dist 318 files.
- Packages: /workspace/hybrd-releases/hybrd-dist-codenav.zip (318 files), hybrd-source-codenav.tar.gz (no node_modules, dist, screenshots, .env* except .env.example, or tools/usda).
- Pushes: source be4d5af → fa48345; main 4e18ff8 → a52525c (fast-forward, README.md and .nojekyll kept). .git backup: /workspace/hybrd-deploy/git-backup-before-codenav.
- Pages run 49979388620: success (04:54:45–04:55:07 UTC = 11:54–11:55 PM ET).
- Live: version.json build 2026.12.16-codenav; 318/318 dist files byte-identical; /hybrd/, admin/, train/, fuel/, record/, social/, messages/, burn/, score/, me/, settings/, legal/, a/, help/requests/, help/report-problem/, help/misconduct/ and others 200; admin/code/, code/, unknown route: 404 with SPA shell (expected); all 6 media/*.mp4 200 and Range 206; config.js points at mlewgbvdwkvmajsigphz.
- Note: this deploy entry was appended after the source push, so the source branch notes end at the "Local, not deployed" codenav entry.
- Jose: refresh / Cmd+Shift+R, check Settings shows Build 2026.12.16-codenav.

## Bot & scam watch (HYBRD Staff › Bot & scam watch, v2.1) — Local, not deployed, 17 Dec 2026
- Jose asked for a staff feature to detect and remove bots and scammers. Built locally only: nothing pushed, migration NOT applied to live Supabase (hybrd-beta was only read).
- Migration: supabase/migrations/20261217090000_bot_scam_watch.sql (+ schema.sql section, SETUP.md §20). Tables botguard_settings, risk_flags, risk_events (categories only, 90-day retention), signup_blocks (sha256 of normalised email), disposable_email_domains. Throttle triggers on friend_requests + message-request members; message-request text scan (categories only; friend/accepted chats never scanned); report trigger; undo trigger; auth.users signup guard. Staff RPCs admin_risk_counts/queue/case/act/settings/set_settings (remove + settings owner-only).
- Member side: new report reason "Fake account or bot" (fake → authentic guideline), accepted by reports + message_reports. Friendly signup-block message in src/lib/auth.tsx.
- Console: src/admin/riskCore.ts, riskDemo.ts, botwatch.tsx, admin-bots.css; routes /bots, /bots/:id; nav "Bot & scam watch" with badge.
- Tests: SQL suite green incl. 81 botguard checks (also migration-on-old-schema check, applied twice); tools/test-botguard.ts 69/69; tsc -b clean; all tools/test-*.ts only the 3 known failures. Browser checks tools/shoot-botguard.mjs all pass; previews /workspace/hybrd-previews/botguard-*.png.
- Note: local dist currently holds a VITE_ADMIN_DEMO preview build; rebuild with plain npm run build before any deploy.
- Waiting on Jose: thresholds/limits, message-request text checks on/off, auto-limit High accounts, signup email block, disposable list, then approval to apply the migration + deploy.
## Deploy: Bot & scam watch (build 2026.12.17-botwatch), live 17 Dec 2026, ~4:51 AM ET
- Jose approved "Apply database changes and deploy live" at 4:46 AM ET, with the default settings (queue 30, High 60, message-request checks on, auto-limit High on, signup block on, 46 disposable domains).
- Database: applied supabase/migrations/20261217090000_bot_scam_watch.sql to hybrd-beta (mlewgbvdwkvmajsigphz) via apply_migration. Recorded as version 20261217094757 bot_scam_watch. Checked: 5 tables with RLS, 46 domains, default settings row, 21 functions, 7 triggers (auth.users now has botguard_signup_guard + on_auth_user_created, both enabled), table grants only postgres/service_role, internal functions not executable by anon/authenticated, admin_risk_* authenticated only. Signed-out REST: all 5 tables and all tested RPCs return 401 / 42501. 2 users unchanged, 0 risk flags.
- Advisors delta: security +6 WARN authenticated_security_definer_function_executable (the 6 admin_risk_* RPCs; same pattern as existing admin_* RPCs, gated by staff_require); performance +8 INFO unused_index on the new tables (new, empty). No new ERRORs or RLS warnings.
- Build: APP_BUILD 2026.12.16-codenav to 2026.12.17-botwatch. tsc -b clean; 33 tools/test-*.ts: only the 3 known failures; production npm run build without VITE_ADMIN_DEMO (no demo logins in dist); dist 320 files.
- Packages: /workspace/hybrd-releases/hybrd-dist-botwatch.zip, hybrd-source-botwatch.tar.gz (.env.example kept; no node_modules, dist, screenshots, other .env*, tools/usda). .git backup: /workspace/hybrd-deploy/git-backup-before-botwatch.
- Pushes: source fa48345 to 16667b2; main a52525c to d8d49ec (fast-forward, README.md and .nojekyll kept).
- Pages run 50024909413: success (09:51:14 to 09:51:43 UTC = 4:51 AM ET). GitHub lists its head SHA as a52525c, but the live site serves the new build.
- Live: version.json build 2026.12.17-botwatch; 320/320 dist files byte-identical; main routes 200; admin/bots/, bots/, admin/code/, code/, unknown route: 404 with SPA shell (no static copy; same as earlier admin deep routes); all 6 media/*.mp4 200 and Range 206; config.js points at mlewgbvdwkvmajsigphz.
- Jose: refresh or Cmd+Shift+R, then check Settings shows Build 2026.12.17-botwatch.

## 2026-12-17 — Roadmap build (6 features) — LOCAL ONLY, NOT DEPLOYED
Built locally in /workspace/hybrid-fit-app; nothing pushed to GitHub, nothing applied to Supabase (hybrd-beta). Awaiting Jose's go-live approval after previews.
- Progressive overload: src/lib/overload.ts, TrendChart/Sparkline in components/charts.tsx, ExerciseDetail Progress card, components/StrengthProgress.tsx on Progress. Epley e1RM helpers in calc.ts.
- PR badges + post-workout celebration: src/lib/prs.ts, components/PostWorkout.tsx (WorkoutDetail ?saved=1). Firsts = "Baselines set", milestones are exact facts only, confetti hidden under prefers-reduced-motion.
- Template library (11 HYROX/hybrid/recovery sessions): src/data/workoutLibrary.ts, components/TemplateLibrary.tsx; Train tab "My workouts" renamed "Templates". HYROX stations moved to src/data/hyrox.ts.
- Recovery prompts: src/lib/cooldown.ts (breathing / Post-Workout Downshift / stretch) on the post-workout screen. General wellness only.
- Training calendar: src/lib/trainingCalendar.ts, lib/useCalendar.ts, pages/TrainingCalendar.tsx (/train/calendar), components/TodayTraining.tsx on Home. Suggestions only, with reasons; general wellness, not medical advice.
- Hybrid Score monthly view: src/lib/scorePeriods.ts, ScorePage Week/Month toggle (/score?view=month): month average of daily scores, pillar averages + deltas, same-dates comparison, 6-month bars, last 4 weeks vs 4 before, strength-progress signal (shown beside the score, NOT added into hs-2).
- Styles: src/train-progress.css (theme tokens only). Demo data extended to 12 weeks (sample.ts).
- No migration needed (all derived client-side; library copies use existing templates table).
- Tests: tools/test-overload.ts, tools/test-prs.ts, tools/test-calendar.ts. Suite: 33 pass + the 3 known failures (legal/safety theme tokens, share /a).
- dist = production (non-demo) build from npm run build; /workspace/hybrd-work/roadmap/preview-dist = local-mode copy used for previews. Previews: /workspace/hybrd-previews/roadmap-*.png. Pre-work backup: /workspace/hybrd-work/roadmap/backup-before/.

## Deploy: Roadmap (6 features) (build 2026.12.20-roadmap), live 20 Dec 2026, ~11:20 AM ET
- Jose approved "Deploy live now" at 11:13 AM ET, 20 Dec 2026. No Supabase migration needed; live Supabase (hybrd-beta) not touched.
- Build: APP_BUILD 2026.12.17-botwatch to 2026.12.20-roadmap. node_modules was missing on the box (reinstalled with npm ci). tsc -b clean; 36 tools/test-*.ts: 33 pass, only the 3 known failures (legal/safety theme tokens, share /a). Plain production npm run build without VITE_ADMIN_DEMO; dist 324 files.
- Packages: /workspace/hybrd-releases/hybrd-dist-roadmap.zip, hybrd-source-roadmap.tar.gz (.env.example kept; no node_modules, dist, screenshots, other .env*, tools/usda). .git backup: /workspace/hybrd-deploy/git-backup-before-roadmap.
- Pushes: source 16667b2 to fcd9e70 (includes the botwatch deploy note); main d8d49ec to dbd7fb6 (fast-forward, README.md and .nojekyll kept).
- Pages run 50649389414: success (16:19:26 to 16:20:06 UTC = 11:19 to 11:20 AM ET).
- Live: version.json build 2026.12.20-roadmap; 324/324 dist files byte-identical; main routes 200 incl. train/calendar/; help/ and unknown routes 404 with SPA shell (no static copy, expected); all 6 media/*.mp4 200 and Range 206; config.js points at mlewgbvdwkvmajsigphz.
- Jose: refresh or Cmd+Shift+R, then check Settings shows Build 2026.12.20-roadmap.


## Local-only: UI Polish & Tactile Button Animations (20 Dec 2026)
- Goal: Sharper, cleaner premium surfaces (dark + light themes) and GPU-composited button click/tap animations with pointer-origin ripple and spring press physics.
- Added `src/polish.css` (100% theme tokens, zero raw hex colours, imported after `train-progress.css` in `src/main.tsx`):
  - Layered card/stat/banner elevation with top-edge specular highlights in dark mode and soft ambient shadows in light mode; hover lift on pointer devices (`@media (hover: hover)`).
  - Optical typography & `font-variant-numeric: tabular-nums` on key numeric readouts (stats, score ring, pillars, PRs, trends).
  - Elevated navigation chrome: frosted mobile bottom bar with yellow active indicator pill, desktop Mac sidebar with left-edge yellow active indicator bar, crisp focus rings, spring switch thumb, and spring sheet/toast entrances.
  - Tactile spring press physics (`:active` + `.hy-pressed`) and `.hy-ripple-layer` / `.hy-ripple` radial wave with strict `@media (prefers-reduced-motion: reduce)` fallback.
- Added `src/lib/pressFeedback.ts` (initialized once in `src/main.tsx`): passive `pointerdown` + keyboard Enter/Space handler that spawns GPU-composited pointer-origin ripples inside a dedicated clipped `.hy-ripple-layer` (never clipping overflowing badges like `.s-badge` / `.hc-dot`), skips disabled and map controls, respects `prefers-reduced-motion: reduce`, and cleans up nodes on `animationend` + fallback timer.
- Added `tools/test-polish.ts` (13/13 pass). Full suite: 34/37 pass (only the 3 known failures: `test-legal.ts`, `test-safety.ts`, `test-share.ts`). `npx tsc -b` clean.
- Verified in headless Chrome across dark & light themes, 1440px desktop & 390px iPhone viewports: zero horizontal overflow across Home, Train, Score, Progress, Fuel, Mind, Settings; zero console/page errors; ripple spawn/cleanup and reduced-motion verified.
- Previews saved in `/workspace/hybrd-previews/polish-*.png`. Backup in `/workspace/hybrd-work/ui-polish/backup-before/`. `dist` is a clean production (non-demo) build; `/workspace/hybrd-work/ui-polish/preview-dist` is the local-mode preview copy. Not pushed or deployed.

## Deploy: UI polish & button animations (build 2026.12.20-polish), live 20 Dec 2026, ~10:08 PM ET
- Jose approved "Deploy live now" (card t61s565) at 10:05 PM ET, 20 Dec 2026. No Supabase migration; live Supabase not touched.
- Build: APP_BUILD 2026.12.20-roadmap to 2026.12.20-polish. tsc -b clean; 37 tools/test-*.ts: 34 pass, only the 3 known failures (legal/safety theme tokens, share /a). Plain production npm run build without VITE_ADMIN_DEMO; dist 324 files.
- Packages: /workspace/hybrd-releases/hybrd-dist-polish.zip, hybrd-source-polish.tar.gz (.env.example kept; no node_modules, dist, screenshots, other .env*, tools/usda). .git backup: /workspace/hybrd-deploy/git-backup-before-polish.
- Pushes: source fcd9e70 to ccdc772 (includes the roadmap deploy note); main dbd7fb6 to d29bc59 (fast-forward, README.md and .nojekyll kept).
- Pages run 50712064088: success (02:07:44 to 02:08:22 UTC = 10:07 to 10:08 PM ET).
- Live: version.json build 2026.12.20-polish; 324/324 dist files byte-identical; main routes 200 incl. train/calendar/; help/ and unknown routes 404 with SPA shell (no static copy, expected); all 6 media/*.mp4 200 and Range 206; config.js points at mlewgbvdwkvmajsigphz, betaGateEnabled true.
- Jose: refresh or Cmd+Shift+R, then check Settings shows Build 2026.12.20-polish.

## 2026-12-20 — Voice messages in Messages (local only, not deployed)
- **What was built:** Added cross-device audio/voice messaging to HYBRD Messages (1:1 DMs and group chats), working in both live Supabase mode and local/demo mode.
  - **Recording (`src/pages/Messages.tsx`, `src/components/VoiceMessage.tsx`, `src/lib/voiceMessage.ts`):** Empty composer shows a crisp circular Mic button (swaps to Send when typing or attaching media/workout, fitting 390px phones cleanly). Tapping Mic opens a live recording bar with pulsing red indicator, `tabular-nums` elapsed timer, live `AnalyserNode` waveform (with graceful fallback), Cancel (trash), Stop-to-preview, and instant Send. Capped at 120 s (auto-stops cleanly into preview) and 5 MB. Releases all `MediaStream` tracks and closes `AudioContext` on cancel, send, unmount, or conversation switch. Maps mic permission/device/browser errors to clear inline banners.
  - **Cross-device codec strategy:** Prefers `audio/mp4;codecs=mp4a.40.2` / `audio/mp4` (native playback across iOS Safari, Android Chrome, and Mac Chrome), then falls back to `audio/webm;codecs=opus` / `audio/webm` (supported on Chrome and iOS 17.4+ Safari), then `audio/ogg;codecs=opus`. Strips codec parameters before uploading to Supabase Storage so `allowed_mime_types` matches cleanly.
  - **Playback bubble (`src/components/VoiceMessage.tsx`, `src/components/Messages.tsx`):** Messenger/iMessage-style bubble inside sent & received DM bubbles with Play/Pause, 32-bar interactive scrubbable waveform (pointer drag + keyboard arrows), `tabular-nums` time readout, playback speed pill (`1x` → `1.5x` → `2x`), and a single-active playback coordinator so starting one voice message pauses any other. Thread list preview shows a mic icon + `Voice message · 0:xx`. Respects `prefers-reduced-motion: reduce` and uses 100% theme tokens (zero raw hex colors).
  - **Local-only DB & Storage migration (`supabase/migrations/20261220220000_dm_voice_messages.sql`, also folded into `supabase/schema.sql` and `SETUP.md`):** Not applied live. Adds `'audio'` to `messages_kind_chk`, adds audio MIME types (`audio/mp4`, `audio/webm`, `audio/ogg`, `audio/mpeg`, `audio/aac`, `audio/wav`) to the private `message-media` bucket (existing participant-only Storage RLS and `dm_can_read_object` apply automatically), enforces 5 MB and 120 s (125 s tolerance) caps in `messages_before_insert()`, and blocks text editing of audio messages in `messages_before_update()` (unsend still clears media). `botguard_messages_scan` already runs `WHEN (new.kind = 'text')` so audio messages do not interfere.
  - **Code snapshot bump:** Raised `MAX_TEXT` in `tools/source-bundle.mjs` from 400 KiB to 512 KiB so `supabase/schema.sql` (~410 KiB) remains included in the Staff › Code snapshot (`test-code.ts` 81/81 passing).
  - **Verification:** `npx tsc -b` clean; `npm run build` clean; all `tools/test-*.ts` pass (including new `tools/test-voice-messages.ts`, `test-messages.ts`, `test-code.ts`, `test-theme.ts`, `test-polish.ts`) except the 3 pre-existing known failures (`test-legal.ts`, `test-safety.ts`, `test-share.ts`). Headless Chrome verified zero console errors, zero horizontal overflow across 1440px and 390px in dark & light themes, single-active playback, speed cycling, and full record → preview → send flow. SQL test written at `tools/sql/test-voice-messages.sql` (local Postgres server not installed on this box).
  - **Previews:** `/workspace/hybrd-previews/voicemsg-{desktop-dark,desktop-light,mobile-dark,mobile-light,mobile-recording,mobile-inbox}.png`. Backups in `/workspace/hybrd-work/voice-messages/backup-before/`.

## Deploy: DM voice messages (build 2026.12.20-voicemsg), live 20 Dec 2026, ~10:49 PM AST
- Jose approved "Apply database changes and deploy live" (card t62s575, 10:44 PM).
- Live migration on hybrd-beta (mlewgbvdwkvmajsigphz): version 20261221024531 "dm_voice_messages" (file supabase/migrations/20261220220000_dm_voice_messages.sql).
  - messages_kind_chk now allows 'audio'; message-media bucket stays private, bucket limit stays 50 MB (videos share it), audio MIME types added (audio/mp4, audio/webm, audio/ogg, audio/mpeg, audio/aac, audio/wav).
  - messages_before_insert() validates audio paths and enforces 5 MB / 125 s; messages_before_update() blocks editing audio messages.
  - Signed-out: REST messages 401; storage upload refused by RLS; public object URL "Bucket not found". 47 messages / 2 users unchanged.
  - Advisors unchanged: security 207 findings, performance 72 findings, 0 new.
- Checks: tsc -b clean; only the 3 known failures (test-legal, test-safety, test-share). Production build without VITE_ADMIN_DEMO.
- Packages: /workspace/hybrd-releases/hybrd-dist-voicemsg.zip, hybrd-source-voicemsg.tar.gz. .git backup: /workspace/hybrd-deploy/git-backup-before-voicemsg.
- source ccdc772 -> 0fcbc90; main d29bc59 -> 5bb69a2. Pages run 50716771240 succeeded.
- Live: version.json 2026.12.20-voicemsg; 324/324 dist files byte-identical; routes incl. messages/ and train/calendar/ 200 (/help/ has no index page, 404 as before; help/requests|report-problem|misconduct 200); 6 bg mp4 200 + 206; config.js points at mlewgbvdwkvmajsigphz.


## Video Thumbnails in Messages (Local Only — Dec 22, 2026)
- **Root cause fixed:** `prepareVideo()` in `src/lib/gallery.tsx` previously probed a detached `<video>` element (which frequently stalled/timed out on iOS Safari `.MOV` files). When probing failed, it drew a fake `#141414` canvas with a `#ffe600` yellow play triangle and `"MOV video · 0:07"` text and uploaded that as `media.poster_path`, causing iOS Safari's native circular play button to overlap the yellow triangle and hide the real video frame.
- **Client-side thumbnail extraction:** Added `src/lib/videoThumb.ts` (`extractVideoFrame`, `fitThumbSize`, `pickSeekTime`, `fmtVideoDuration`, `videoPosterUrlWithFragment`, `posterMimeFromPath`, `clampBubbleAspect`, `isMostlyBlackFrame`). Attaches an offscreen `muted` + `playsInline` `<video>` to the DOM, calls `load()`, waits for metadata/seeked with a silent `play()`/`pause()` fallback for iOS WebKit, retries if the first frame is pure black, encodes a crisp max-640px JPEG thumbnail (quality 0.82), and always cleans up DOM elements and object URLs.
- **No fake placeholders uploaded:** `prepareVideo()` now returns `hasRealPoster` and `msgThumb`. `src/pages/Messages.tsx` only attaches `poster` when a real video frame was decoded, shows the real thumbnail (or a live `<video #t=0.1>` fallback) in the composer preview with a single frosted mini play badge and duration readout, and revokes blob URLs on change/unmount.
- **Bubble UI & legacy fallback:** Added `VideoMessageBubble` in `src/components/Messages.tsx` + styles in `src/styles.css` (using theme tokens, zero raw dark greys). Renders a single frosted-dark circular play button and bottom-right tabular duration pill over the thumbnail, falls back to a live `<video src="...#t=0.1" preload="metadata" muted playsInline>` (`pointer-events: none`) for legacy videos without a stored thumbnail, and swaps seamlessly to inline `<video controls playsInline autoPlay>` on tap.
- **Supabase storage:** No live DB migration required (`public.messages.media` jsonb already stores `poster_path` and `message-media` already allows `image/jpeg` with participant-only RLS). Updated `src/lib/messagesSupabase.ts` to preserve poster MIME on forward and best-effort remove both `path` and `poster_path` on `unsend()`.
- **Tests & previews:** Added `tools/test-video-thumbs.ts` (29/29 passed); `npx tsc -b` clean; all `tools/test-*.ts` pass aside from the 3 known failures (`test-legal`, `test-safety`, `test-share`). Headless Chrome verified desktop (1440px) and iPhone (390px) dark/light themes, real MP4 thumbnail extraction in composer, live fallback decoding, and tap-to-play. Previews saved in `/workspace/hybrd-previews/videothumb-*.png`. Not deployed yet.


## Deploy: video thumbnails in Messages (build 2026.12.22-videothumb), live 22 Dec 2026, ~12:45 PM AST
- Jose approved "Deploy live now" (card t63s587, 12:42 PM AST). No Supabase migration (messages.media already stores poster_path; message-media already allows image/jpeg). Live Supabase not touched.
- Checks: tsc -b clean; only the 3 known failures (test-legal, test-safety, test-share). Production build without VITE_ADMIN_DEMO.
- Packages: /workspace/hybrd-releases/hybrd-dist-videothumb.zip, hybrd-source-videothumb.tar.gz. .git backup: /workspace/hybrd-deploy/git-backup-before-videothumb.
- source 0fcbc90 -> 9128b2c (also carried the voicemsg deploy note); main 5bb69a2 -> 0c7d742. Pages run 51113346572 succeeded.
- Live: version.json 2026.12.22-videothumb; 325/325 dist files byte-identical; routes incl. messages/ and train/calendar/ 200 (/help/ 404 as before); 6 bg mp4 200 + 206; config.js points at mlewgbvdwkvmajsigphz.

## 2026-12-22 — Voice message reactions + options menu (LOCAL ONLY, not deployed)
- Request (t64u): press-and-hold on sent/received voice messages should open the emoji reaction bar + action menu like video messages.
- Root cause: VoiceMessageBubble stopped pointerdown propagation on its root (and on the waveform), so the bubble's usePressToReact never saw the press. The waveform also sought immediately on pointer-down and captured the pointer. Also found: in headless touch emulation, lifting the finger after a long-press sent a click to the menu backdrop, which closed the menu straight away (affected all message kinds in that emulation).
- Fix: VoiceMessage.tsx lets pointer events bubble; the waveform seeks on a quick tap (release), scrubs only on a horizontal drag, and does nothing on a still hold; clicks inside the voice bubble are swallowed while the menu is open. Messages.tsx: the backdrop ignores clicks until a new press starts after a long-press opened the menu. CSS: -webkit-touch-callout/user-select none on .dm-voice.
- Menu for audio: Reply (quote "Voice message · 0:mm" + mic icon), Forward, Download (direct save, hybrd-voice-message-YYYY-MM-DD.<m4a|webm|ogg|wav>; audio is not in the photo/video approval flow, whose DB check only allows image/video/workout), Unsend for everyone (own), Delete for me, Report (received). No Edit (canEdit excludes audio; DB blocks it).
- No DB migration: message_reactions is keyed by message_id; forward copies media client-side; unsend already removes media.path from storage.
- Tests: tools/test-voice-messages.ts now 55 checks. tsc -b clean; only the 3 known failures (legal, safety, share). Headless Chrome: 94/94 checks at 390px + 1440px, dark + light.
- Backups: /workspace/hybrd-work/voice-menu/backup-before/. Previews: /workspace/hybrd-previews/voicemenu-*.png. APP_BUILD unchanged (2026.12.22-videothumb).


## Deploy: voice message reactions + options menu (build 2026.12.22-voicemenu), live 22 Dec 2026, ~1:13 PM AST
- Jose approved "Deploy live now" (card t64s599, 1:10 PM AST). No Supabase migration needed; live Supabase not touched.
- Checks: tsc -b clean; only the 3 known failures (test-legal, test-safety, test-share). Production build without VITE_ADMIN_DEMO.
- Packages: /workspace/hybrd-releases/hybrd-dist-voicemenu.zip, hybrd-source-voicemenu.tar.gz. .git backup: /workspace/hybrd-deploy/git-backup-before-voicemenu.
- source 9128b2c -> f721fa8 (also carried the videothumb deploy note); main 0c7d742 -> 7861955. Pages run 51119692714 succeeded.
- Live: version.json 2026.12.22-voicemenu; 325/325 dist files byte-identical; routes incl. messages/, messages/chat/ and train/calendar/ 200 (/help/ 404 as before); 6 bg mp4 200 + 206; config.js points at mlewgbvdwkvmajsigphz.

## Local build (NOT deployed / NOT migrated): Social Go Live ($0 Friends-Scale P2P WebRTC), 22 Dec 2026
- Built locally in `/workspace/hybrid-fit-app`; live Supabase (`hybrd-beta`, `mlewgbvdwkvmajsigphz`) and GitHub were NOT modified.
- Transport abstraction: `src/lib/live.ts` (pure rules, staleness, visibility, rate limits, `MAX_LIVE_VIEWERS = 8`), `src/lib/liveTransport.ts` (provider-agnostic interface so LiveKit/Cloudflare/Mux can be swapped in later without UI rewrites), `src/lib/liveP2pTransport.ts` ($0 P2P WebRTC 1-to-N fanout over private Supabase Realtime Broadcast `live:<streamId>` using `getIceServers`), `src/lib/liveApi.ts`, `src/lib/liveDemo.ts`, `src/lib/liveSupabase.ts`.
- UI: `src/components/LiveStream.tsx` (`PreLiveSheet`, `LiveBroadcasterModal`, `LiveViewerModal` portaled to `document.body`), `src/live.css` (dark/light tokens, `prefers-reduced-motion: reduce`, `tabular-nums`), wired into `src/components/Social.tsx` (`StoriesRing` pulsing `LIVE` ring) and `src/pages/Social.tsx` (composer `Live` button).
- Moderation/Safety: added `'live_stream'` to `ReportTarget` / `ReportTargetType` and `public.reports`, staff can end any active stream via `public.live_end`.
- Local migration ready (not applied live): `supabase/migrations/20261222140000_social_live_streams.sql` (mirrored in `supabase/schema.sql`, documented in `SETUP.md`, SQL test in `tools/sql/test-live.sql`).
- Verification: `npx tsc -b` clean; `tools/test-live.ts` 7/7 pass; `tools/test-confirm.ts` 42/42 pass; `tools/test-polish.ts` 13/13 pass; full `tools/test-*.ts` 37/40 pass (only the 3 known failures: `test-legal`, `test-safety`, `test-share`); local Postgres service was not running so SQL tests were not executed against PG; production `npm run build` clean; headless Chrome passed with 0 errors and 0 horizontal overflow on iPhone (390px dark/light) and desktop (1440px dark). Previews in `/workspace/hybrd-previews/live-*.png`.

## Deploy: Social Go Live (build 2026.12.22-golive), live 22 Dec 2026, ~1:58 PM AST
- Jose approved "Apply database changes and deploy live" (card t67s620).
- Live Supabase hybrd-beta (mlewgbvdwkvmajsigphz): migration social_live_streams applied as version 20261222174958. public.live_streams exists with RLS and 4 policies; live_heartbeat, live_end, live_topic_ok and live_streams_before_insert exist; realtime.messages policies live_broadcast_read/write exist; reports_target_chk includes live_stream. Existing profiles (2) and reports (0) unchanged; live_streams has 0 rows. Signed-out anon cannot select live_streams or execute live_topic_ok.
- Advisors (security) before: rls_enabled_no_policy 5, function_search_path_mutable 6, anon_security_definer_function_executable 47, authenticated_security_definer_function_executable 148, auth_leaked_password_protection 1. After: anon 48 and authenticated 152. New findings are the new live SECURITY DEFINER functions; live_streams_before_insert is executable by anon the same way existing trigger functions stories_before_insert, reports_before_insert and posts_before_insert already are. No other new advisor categories.
- Before deploy, src/live.css was missing its trailing keyframes, desktop rules and prefers-reduced-motion block (animations referenced undefined keyframes). Restored those rules locally, then rebuilt. tools/test-live.ts 7/7 after the restore.
- Checks: tsc -b clean; tools/test-*.ts 37/40, only the 3 known failures (test-legal, test-safety, test-share). Production build without VITE_ADMIN_DEMO. Local SQL suite not run (initdb not installed).
- Packages: /workspace/hybrd-releases/hybrd-dist-golive.zip, /workspace/hybrd-releases/hybrd-source-golive.tar.gz. .git backup: /workspace/hybrd-deploy/git-backup-before-golive.
- source f721fa8 -> e433d70; main 7861955 -> 81c7fcf. Pages run 51129529445 succeeded.
- Live: version.json 2026.12.22-golive; 325/325 dist files byte-identical; routes 200 except /help/ and unknown path 404 (same as before); 6 bg mp4 200 + 206; config.js points at mlewgbvdwkvmajsigphz.

## Local fix (NOT deployed yet): Go Live connection, iOS camera handoff, and host profile/avatar, 22 Dec 2026
- Root causes found from live `hybrd-beta` logs & code inspection (no DB migration needed):
  1. `src/lib/liveSupabase.ts` queried nonexistent `avatar_url` / `verified` on `public.social_profiles` (Postgres 42703 / HTTP 400), causing fallback to "HYBRD Athlete" (`HA` / `HYBRD`). Fixed to select `avatar_path, is_verified` and sign avatars from the `social` bucket.
  2. `src/components/LiveStream.tsx` had unstable `useEffect` deps (`onClose` inline arrow fn in `LiveViewerModal`, `me` object in `LiveBroadcasterModal`), tearing down active connections on re-renders. Stabilized with refs and added a "Retry connection" button on error/network_blocked states.
  3. `src/lib/liveP2pTransport.ts` did not call `sb.realtime.setAuth()` before subscribing to private `live:<streamId>` channels, leaked failed channels on error (causing repeated post-end `Unauthorized` log spam), and did not retry viewer `join` signals or wrap remote tracks in a fresh `MediaStream` on `ontrack`. Fixed all four.
  4. iOS Safari camera handoff from `PreLiveSheet` to `LiveBroadcasterModal` now detaches preview `srcObject`, applies explicit `muted` / `playsinline` / `webkit-playsinline` DOM attributes before `play()`, and auto-reopens the camera if a handed-off video track is not live.
- Checks: `npx tsc -b` clean; `tools/test-live.ts` 10/10 pass; full `tools/test-*.ts` 37/40 pass (only the 3 known failures); production `npm run build` clean; headless Chrome passed with 0 errors and 0 horizontal overflow.

## Deployed: Build 2026.12.22-golivefix (Go Live fixes), 22 Dec 2026
- Jose approved deploying the Go Live fix ("Deploy fix live now"). Frontend only; no database migration.
- Fixes: real host name/avatar on the LIVE ring (social_profiles avatar_path/is_verified + signed avatars), stable broadcaster/viewer connection effects, Realtime auth before private live:<id> channel + failed-channel cleanup + viewer join retry, iOS Safari camera handoff (playsinline/muted, detach preview), and a "Retry connection" button.
- Checks before deploy: npx tsc -b clean; tools/test-live.ts 10/10; full tools/test-*.ts 37/40 (only known test-legal, test-safety, test-share); production npm run build clean.
- Pushed source 6d92373 and main f81e9e7 (fast-forward). GitHub Pages run 51138739277 succeeded.
- Live https://cryp2x1.github.io/hybrd/: version.json 2026.12.22-golivefix; 325/325 dist files byte-identical; 84/84 generated route pages HTTP 200; 6/6 background mp4 HTTP 200 and 206; config.js points at mlewgbvdwkvmajsigphz.
- Archives: /workspace/hybrd-releases/hybrd-dist-golivefix.zip, /workspace/hybrd-releases/hybrd-source-golivefix.tar.gz. .git backup: /workspace/hybrd-deploy/git-backup-before-golivefix.

## Local fix (NOT deployed yet): Profile › About you Age/Height/Weight inputs can be cleared, 22 Dec 2026
- Jose (iPhone): "On the age section it doesn't let me delete the entire thing to write the actual age" (Age stuck on a single digit like 3).
- Cause: Settings › Profile Age was a controlled input `value={p.age || ''}` whose onChange only saved when `parseInt(v) > 0 && < 120`. Deleting the last digit gives "", which was ignored, so React re-rendered the previous value (e.g. 34 → 3 → backspace → snaps back to 3). Height and Weight used uncontrolled `defaultValue`, so they could be cleared, but they never refreshed when units changed or the profile synced, and saved any partial value > 0.
- Fix: new `src/components/DraftNumber.tsx` + pure helpers `src/lib/draftNumber.ts`. Local string draft while editing (type=text, inputMode numeric for Age / decimal for Height & Weight), only complete in-range values are committed, empty/invalid on blur restores the value from when editing began and shows an inline hint (`.field-hint`), draft re-syncs when the stored value changes from outside (unit switch, sync). Applied to Age, Height, Weight on Settings › Profile.
- New test `tools/test-draft-number.ts` 29/29. tsc -b clean; tools/test-*.ts 38/41 (only known test-legal, test-safety, test-share fail); npm run build clean. Headless Chrome iPhone 390×844 dark, local mode: Age/Height/Weight clear to "" via select-all+delete and digit-by-digit backspace, retype works, empty/invalid blur restores + hint, values persist after reload, unit switch updates Height/Weight, 0 errors, no horizontal overflow. Previews: /workspace/hybrd-previews/profile-age-fix-iphone-dark.png and profile-age-cleared-iphone-dark.png.
- Not pushed or deployed; no database changes.

## Deployed: Build 2026.12.22-agefix (Profile Age/Height/Weight inputs), 22 Dec 2026, ~3:06 PM AST
- Jose approved "Deploy fix live now" (card t69s642). Frontend only; no database migration; live Supabase not touched.
- Fix: Settings › Profile › About you Age, Height and Weight use a draft-string numeric input, so each field can be cleared completely and retyped (Age used to snap back to the last digit). Empty or invalid on blur restores the previous value with an inline hint; fields re-sync on unit switch.
- Checks before deploy: npx tsc -b clean; tools/test-*.ts 38/41 (only known test-legal, test-safety, test-share); tools/test-draft-number.ts 29/29; production npm run build clean. No scratch scripts in source.
- Packages: /workspace/hybrd-releases/hybrd-dist-agefix.zip, /workspace/hybrd-releases/hybrd-source-agefix.tar.gz. .git backup: /workspace/hybrd-deploy/git-backup-before-agefix.
- source 6d92373 -> dd6ae2a; main f81e9e7 -> 79470e9 (fast-forward). Pages run 51144394102 succeeded.
- Live https://cryp2x1.github.io/hybrd/: version.json 2026.12.22-agefix; 325/325 dist files byte-identical; 84/84 generated route pages HTTP 200 (/help/ and unknown paths 404, same as before); 6/6 background mp4 HTTP 200 and 206; config.js points at mlewgbvdwkvmajsigphz.

## Local build (NOT deployed / NOT migrated): HYBRD Staff › Insights — owner-only Audience Insights, 24 Dec 2026
- Jose: "on the HYBRD staff app I would like to add a feature in which me as the owner of the app I’m able to see from where countries people are using the app, age, gender and activities per day".
- Already in Supabase (reused, nothing duplicated): age/sex in `profiles.data` (synced app profile JSON; optional `dob`), date of birth in `social_private.birth_date`, activities in `public.workouts` (day + data.type). No country/timezone was stored anywhere before.
- New local migration `supabase/migrations/20261224050000_owner_audience_insights.sql` (mirrored at the end of `supabase/schema.sql`, NOT applied to hybrd-beta):
  - `public.audience_presence` (user_id, country_code ISO alpha-2, country_source timezone|locale, first_seen_at, last_seen_at). RLS on, no policies, all API grants revoked. No IP, no GPS, no time zone name.
  - `public.audience_touch(p_country, p_source)`: signed-in only, writes the caller's own row, upper-cases/validates the code, junk ignored, writes at most every 10 min unless the country changed.
  - `public.admin_audience_insights(p_days)`: `staff_require(true)` owner check, search_path public, pg_temp, revoked from public/anon, granted to authenticated. Returns aggregates only: totals, countries (Unknown last), age buckets + known + average, gender, daily series (7/14/30/90), activity types, peak day. Age/sex only counted once profile.onboarded = true (defaults are age 30 / male). Workouts skip deleted, rest days and sample data. Active in range = opened app (last seen), signed in, or logged an activity.
  - SQL test `tools/sql/test-insights.sql` run in PGlite (schema.sql applied twice + migration rerun): 21/21 ok.
- App: `src/lib/insights.ts` (pure helpers), `src/lib/tzCountry.ts` (generated IANA zone → country map), `src/lib/audienceSync.ts` called from `src/App.tsx` for signed-in accounts (on open, tab visible, back online; throttled to 6 h per user+country). Best effort; ignored until the migration exists.
- Staff UI: `src/admin/insights.tsx` + `src/admin-insights.css`, nav item + route `/insights` owner-only (same `owner: true` / `can(role,'staff')` gate as Staff and Code; moderators see no tab and get "Owners only"). Range switch 7/14/30/90d, Refresh, KPI row, daily bar chart with hover/tap/focus tooltip, activity type breakdown, countries table, age bars, gender segments, privacy note. Demo backend `src/admin/insightsDemo.ts` sample data labelled "Sample data · Admin Demo mode, not real HYBRD stats".
- Checks: npx tsc -b clean; tools/test-insights.ts 48/48; tools/test-*.ts 39/42 (only known test-legal, test-safety, test-share fail); production npm run build clean and dist has no demo accounts (demo preview built separately in /tmp/hybrd-ins-demo). Headless Chrome demo preview: 35/35 checks, 0 console/page errors, 0 horizontal overflow.
- Previews: /workspace/hybrd-previews/staff-insights-desktop-dark.png, staff-insights-desktop-light.png, staff-insights-iphone-dark.png (+ -countries crops, staff-insights-moderator-blocked.png). Backup before changes: /workspace/hybrd-work/insights/backup/.
- Open point: Privacy Policy lists what is collected; adding a coarse country code may deserve a one-line mention (not changed).

## Deployed: Build 2026.12.24-insights (owner-only Staff › Insights), 24 Dec 2026, ~12:54 AM AST
- Jose approved "Apply database changes and deploy live" (card t72s662).
- Mobile polish before build: `.ins-ctr.head > span { white-space: nowrap; }` so the Countries header row stays on one line on iPhone.
- Live Supabase hybrd-beta (mlewgbvdwkvmajsigphz): migration owner_audience_insights applied as version 20261224045117 (12:51 AM AST). audience_presence: RLS on, 0 policies, 0 rows, no anon/authenticated table SELECT. audience_touch and admin_audience_insights exist (SECURITY DEFINER, search_path public, pg_temp); anon cannot execute either; authenticated can (owner check inside insights). users 2, profiles 2, workouts 56 unchanged.
- Advisors (security): rls_enabled_no_policy 5 -> 6 (audience_presence, intentionally locked with no policies); authenticated_security_definer_function_executable 152 -> 154 (audience_touch, admin_audience_insights); anon 48, function_search_path_mutable 6, leaked password protection 1 unchanged.
- Checks: npx tsc -b clean; tools/test-*.ts 39/42 (only known test-legal, test-safety, test-share); production npm run build clean, no demo accounts in dist.
- Packages: /workspace/hybrd-releases/hybrd-dist-insights.zip, /workspace/hybrd-releases/hybrd-source-insights.tar.gz. .git backup: /workspace/hybrd-deploy/git-backup-before-insights.
- source dd6ae2a -> 61dd37f; main 79470e9 -> d490519 (fast-forward; README.md restored after the dist mirror removed it, .nojekyll kept). Pages run 51512845456 succeeded.
- Live https://cryp2x1.github.io/hybrd/: version.json 2026.12.24-insights; 327/327 dist files byte-identical; 85/85 generated route pages HTTP 200 (/help/ and unknown paths 404 as before); 6/6 background mp4 HTTP 200 and 206; config.js points at mlewgbvdwkvmajsigphz.

## Local fix (NOT deployed, live DB untouched): iPhone ⇄ iPhone video/voice calls never connect, 27 Dec 2026
- Jose: "When calling video call on the app in between iPhone to IPhone it's having an issue to connect each other."
- Live hybrd-beta (read-only): calls between JM Cruz (cc2731e6, iPhone, PacketHub) and MDelis Cruz (6c58246e, iPhone, Puerto Rico Telephone Co), times AST:
  - 00:32:46 video, JM called, answered 00:32:56, ended 00:33:11 hangup
  - 00:33:16 video, JM called, answered 00:33:19, ended 00:33:34 hangup
  - 00:33:45 video, MDelis called, answered 00:33:49, ended 00:33:56 hangup
  - 00:35:25 voice, JM called, answered 00:35:32, ended 00:35:50 hangup
  All answered (call_start / call_answer / call_participants 200/204). Both sides kept sending call_heartbeat every ~3 s after answering until hangup; the app only heartbeats that fast while outgoing/connecting, and every 10 s once active, so neither side ever reached "connected".
  Edge logs: no 400/401 on call endpoints; only error is an unrelated POST /rest/v1/reactions 403 at 00:34:59 AST. Realtime websocket upgrades 101. realtime_logs only has tenant startup lines (00:19 AST). realtime.messages stores no broadcast rows. Edge functions: none deployed (turn-credentials not deployed). public/config.js turnFunction/turnUrls empty, so calls are STUN-only.
- Code findings (local fixes):
  1. src/lib/callsSupabase.ts SupabaseSignal joined the private call:<id> channel without calling realtime.setAuth(session token) first, ignored CHANNEL_ERROR / TIMED_OUT / CLOSED (no retry, so queued offers/answers/ICE were never sent), and did not serialize sends. Fixed: setAuth before join, retry with backoff (0.5 s → 4 s) on failure and on close mid-call, failed channels removed, ordered sends, call-debug log lines.
  2. src/lib/callEngine.ts: signaling messages were handled concurrently (void handle), ICE candidates arriving before the sender's hello/offer were dropped, and a lost offer/answer was only partly recovered (polite 4 s fallback; lost answer never). Fixed: ordered handling chain, early ICE buffered per sender and applied when the peer is created, repeated hello from a known unconnected peer re-sends our offer (have-local-offer) or answer (stable after answering), or offers if impolite and nothing negotiated.
  3. loadParticipants: a failed lookup produced an empty allow-list that would drop every signal; now leaves filtering off (private channel already restricts to participants).
  - Not bugs: ICE queue before setRemoteDescription already existed; iOS playback helper (playsInline/muted/play retries/tap to resume) unchanged; Call UI effects unchanged.
- TURN is still required for reliability on cellular / strict NAT even with these fixes. Needs Jose's Metered secrets + deploying turn-credentials + turnFunction: 'supabase'.
- Tests: new tools/test-call-signal.ts 14/14; tools/test-calls.ts 107/107; tools/test-calls-webrtc.mjs 37 ok; tools/test-calls-xbrowser.mjs (WebKit ⇄ Chrome) all passed. Full tools/test-*.ts 40/43, only known test-legal, test-safety, test-share fail. npx tsc -b clean; npm run build clean. No UI change, no previews. Backups: /workspace/hybrd-callfix-hb38/.

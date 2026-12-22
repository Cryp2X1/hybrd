import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/anton/400.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './styles.css';
import './moderation.css';
import './live.css';
import './train-progress.css';
import './polish.css';
import { initPressFeedback } from './lib/pressFeedback';
import { App } from './App';
import { AuthProvider } from './lib/auth';
import { StoreProvider } from './lib/store';
import { RecorderProvider } from './lib/recorder';
import { MediaProvider } from './lib/gallery';
import { ToastProvider } from './lib/toast';
import { ConfirmProvider } from './components/ConfirmDialog';
import { SocialProvider } from './lib/socialStore';
import { SafetyProvider } from './lib/safetyStore';
import { MessagesProvider } from './lib/messagesStore';
import { CallProvider } from './lib/callStore';
import { captureSpotifyCallback } from './lib/spotify';
import { clearLegacyData } from './lib/legacy';
import { captureInvite } from './lib/beta';
import { BetaGate } from './components/BetaGate';
import { initPwa, UpdateBanner } from './lib/pwa';

// Supabase auth emails land on the app root (?next=...). Route there after the session is picked up.
const basename = import.meta.env.BASE_URL.replace(/\/$/, '');
// Spotify's PKCE callback also lands on the app root (?code=&state=). Take it before Supabase looks at ?code=.
captureSpotifyCallback();
clearLegacyData();
// Private beta: ?invite=CODE unlocks this browser and is removed from the address bar.
captureInvite();
initPressFeedback();

// Staff console (/hybrd/admin/...): its own login, layout and routes, none of the consumer app shell or beta gate.
const isAdmin = /^\/admin(\/|$)/.test(location.pathname.slice(basename.length));
const AdminApp = lazy(() => import('./admin/AdminApp'));
if (isAdmin) {
  const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex, nofollow'; document.head.appendChild(m);
  document.documentElement.classList.add('adm-doc');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter basename={basename + '/admin'}>
        <ToastProvider>
          <ConfirmProvider>
            <Suspense fallback={null}><AdminApp /></Suspense>
          </ConfirmProvider>
        </ToastProvider>
      </BrowserRouter>
    </StrictMode>,
  );
} else startApp();

function startApp() {

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <BetaGate>
      <AuthProvider>
        <StoreProvider>
          <MediaProvider>
            <SafetyProvider>
            <SocialProvider>
              <MessagesProvider>
                <RecorderProvider>
                  <ToastProvider>
                    <ConfirmProvider>
                    <UpdateBanner />
                    <CallProvider>
                      <App />
                    </CallProvider>
                    </ConfirmProvider>
                  </ToastProvider>
                </RecorderProvider>
              </MessagesProvider>
            </SocialProvider>
            </SafetyProvider>
          </MediaProvider>
        </StoreProvider>
      </AuthProvider>
      </BetaGate>
    </BrowserRouter>
  </StrictMode>,
);

initPwa();
}

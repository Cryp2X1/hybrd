import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/anton/400.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './styles.css';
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

import { LoopBackdrop } from './PageBackdrop';

/**
 * Looping background clip behind the signed-out sign-in / sign-up / forgot / reset screens.
 * Shares its behaviour (fallbacks, iOS autoplay attributes, pause when hidden) with the section backdrops; see PageBackdrop.tsx.
 */
const BASE = import.meta.env.BASE_URL;
export const AUTH_BG_VIDEO = `${BASE}media/auth-bg.mp4`;
export const AUTH_BG_POSTER = `${BASE}media/auth-bg-poster.jpg`;

export default function AuthBackdrop() {
  return <LoopBackdrop src={AUTH_BG_VIDEO} poster={AUTH_BG_POSTER} className="auth-bg" testid="auth-bg" />;
}

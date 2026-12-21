// Global tactile press & pointer-origin ripple feedback for interactive controls.
// GPU-composited (transform + opacity only), respects prefers-reduced-motion, never clips badges or blocks clicks.

const TARGET_SEL = [
  '.btn',
  '.icon-btn',
  '.chip',
  '.seg button',
  '.unit-tog button',
  '.stepper button',
  '.side-nav a',
  '.bottom-nav a',
  '.top-dm',
  '.top-coach',
  '.top-help',
  '.top-set',
  '.top-av',
  '.desk-dm',
  '.desk-help',
  '.side-help',
  '.hc-ic',
  '.hc-ticket',
  '.card.click',
  '.row-link',
  '.pw-opt',
  '.cal-day',
  '.cal-mini-day',
  '.tpl-card',
  '.cf-btn',
].join(',');

const RIPPLE_MS = 540;

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function isDisabled(el: HTMLElement): boolean {
  if ('disabled' in el && (el as HTMLButtonElement).disabled) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  if (el.hasAttribute('data-no-ripple')) return true;
  if (el.closest('.recmap .maplibregl-ctrl, .leaflet-control, [data-no-ripple]')) return true;
  return false;
}

function resolveHost(target: HTMLElement): HTMLElement {
  // Raised Record FAB in bottom-nav: anchor the ripple inside the circular .rec-btn so it stays crisp and centered.
  if (target.matches('.bottom-nav a.rec')) {
    const orb = target.querySelector<HTMLElement>('.rec-btn');
    if (orb) return orb;
  }
  return target;
}

function spawnRipple(host: HTMLElement, clientX: number | null, clientY: number | null) {
  if (prefersReducedMotion()) return;
  const rect = host.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const x = clientX != null ? Math.max(0, Math.min(rect.width, clientX - rect.left)) : rect.width / 2;
  const y = clientY != null ? Math.max(0, Math.min(rect.height, clientY - rect.top)) : rect.height / 2;

  const dx = Math.max(x, rect.width - x);
  const dy = Math.max(y, rect.height - y);
  const diameter = Math.ceil(Math.hypot(dx, dy) * 2.15);

  // Dedicated clipped overlay layer so overflowing badges (.s-badge, .hc-dot) on the host are never clipped.
  let layer = host.querySelector<HTMLElement>(':scope > .hy-ripple-layer');
  if (!layer) {
    layer = document.createElement('span');
    layer.className = 'hy-ripple-layer';
    layer.setAttribute('aria-hidden', 'true');
    host.appendChild(layer);
  }

  while (layer.childElementCount >= 3) layer.firstElementChild?.remove();

  const ripple = document.createElement('span');
  ripple.className = 'hy-ripple';
  ripple.style.width = diameter + 'px';
  ripple.style.height = diameter + 'px';
  ripple.style.left = x + 'px';
  ripple.style.top = y + 'px';
  layer.appendChild(ripple);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    ripple.remove();
    if (layer && layer.childElementCount === 0) layer.remove();
  };
  ripple.addEventListener('animationend', cleanup, { once: true });
  window.setTimeout(cleanup, RIPPLE_MS + 120);
}

let initialized = false;

export function initPressFeedback(): () => void {
  if (initialized || typeof document === 'undefined') return () => {};
  initialized = true;

  let activeEl: HTMLElement | null = null;
  let releaseTimer: number | null = null;

  const clearPressed = () => {
    if (releaseTimer != null) {
      window.clearTimeout(releaseTimer);
      releaseTimer = null;
    }
    if (activeEl) {
      activeEl.classList.remove('hy-pressed');
      activeEl = null;
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const raw = (e.target as HTMLElement | null)?.closest?.(TARGET_SEL) as HTMLElement | null;
    if (!raw || isDisabled(raw)) return;

    clearPressed();
    const host = resolveHost(raw);
    activeEl = host;
    host.classList.add('hy-pressed');
    releaseTimer = window.setTimeout(clearPressed, 600);
    spawnRipple(host, e.clientX, e.clientY);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.repeat) return;
    const el = document.activeElement as HTMLElement | null;
    if (!el || !el.matches?.(TARGET_SEL) || isDisabled(el)) return;
    const host = resolveHost(el);
    host.classList.add('hy-pressed');
    window.setTimeout(() => host.classList.remove('hy-pressed'), 160);
    spawnRipple(host, null, null);
  };

  document.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
  document.addEventListener('pointerup', clearPressed, { passive: true, capture: true });
  document.addEventListener('pointercancel', clearPressed, { passive: true, capture: true });
  window.addEventListener('blur', clearPressed, { passive: true });
  document.addEventListener('keydown', onKeyDown, { passive: true });

  return () => {
    clearPressed();
    document.removeEventListener('pointerdown', onPointerDown, { capture: true });
    document.removeEventListener('pointerup', clearPressed, { capture: true });
    document.removeEventListener('pointercancel', clearPressed, { capture: true });
    window.removeEventListener('blur', clearPressed);
    document.removeEventListener('keydown', onKeyDown);
    initialized = false;
  };
}

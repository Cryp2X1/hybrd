// The verified checkmark shown next to a person's name everywhere in HYBRD. Only HYBRD staff (owners) can grant it, from
// the staff console (/admin); the database freezes social_profiles.is_verified for app users, so it can't be faked.
// Tested in tools/test-admin.ts.

/** 16-point seal (alternating radii, rounded by the stroke) around a check. Computed once. */
const SEAL = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * i) / 16 - Math.PI / 2;
    const r = i % 2 ? 9.1 : 11;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
})();

export const VERIFIED_LABEL = 'Verified by HYBRD';

export function VerifiedBadge({ size = 15, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`vbadge ${className}`} role="img" aria-label="Verified" title={VERIFIED_LABEL} data-testid="verified-badge">
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
        <polygon className="vbadge-seal" points={SEAL} />
        <path className="vbadge-tick" d="M7.6 12.4l3 3 5.8-6.2" />
      </svg>
    </span>
  );
}

/** Renders the badge only for verified people: <Verified p={profile} />. */
export function Verified({ p, size }: { p?: { verified?: boolean } | null; size?: number }) {
  return p?.verified ? <VerifiedBadge size={size} /> : null;
}

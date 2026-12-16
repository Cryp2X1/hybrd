// HYBRD · staff invite — Supabase Edge Function (Deno). OPTIONAL; NOT DEPLOYED.
// The staff console adds people to staff by the email on their existing HYBRD account (admin_add_staff). This function
// covers the other case: an owner wants to add someone who has no account yet. It emails them a Supabase invite
// (they set a password from the link), then adds them to staff as the calling owner, so the moderation log shows who.
//
// Why a function: sending invites needs the service-role key, which must never be in the static site. Supabase
// provides SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY to Edge Functions automatically.
// Secrets to set: ALLOWED_ORIGINS (e.g. https://cryp2x1.github.io), INVITE_REDIRECT (e.g. https://cryp2x1.github.io/hybrd/).
// Deploy WITH JWT verification (the default):  supabase functions deploy staff-invite
// POST { email, role: 'moderator' | 'owner' } with an OWNER's access token → { ok: true, invited: boolean }

const env = (k: string) => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k) ?? '';
const D = (globalThis as { Deno?: { serve?: (h: (r: Request) => Promise<Response>) => void } }).Deno;
if (D?.serve) D.serve((req: Request) => handle(req, env));

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

export async function handle(req: Request, env: (k: string) => string, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const allowed = env('ALLOWED_ORIGINS').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get('Origin') ?? '';
  const ok = allowed.includes(origin);
  const cors: Record<string, string> = {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0] ?? 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers: cors });
  if (!ok) return json(403, { error: 'origin not allowed' });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });

  const token = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(req.headers.get('Authorization') ?? '')?.[1];
  if (!token) return json(401, { error: 'sign in first' });
  const sbUrl = env('SUPABASE_URL'), anon = env('SUPABASE_ANON_KEY'), service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!sbUrl || !anon || !service) return json(500, { error: 'function not configured' });

  let body: { email?: unknown; role?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'send JSON { email, role }' }); }
  const email = String(body.email ?? '').trim().toLowerCase();
  const role = body.role === 'owner' ? 'owner' : body.role === 'moderator' ? 'moderator' : '';
  if (!EMAIL.test(email) || !role) return json(400, { error: 'a valid email and role (moderator or owner) are required' });

  // 1) The caller must be an OWNER. Checked by the database itself (admin_whoami runs as the caller).
  const asCaller = (fn: string, args: unknown) => fetchImpl(sbUrl + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { Authorization: 'Bearer ' + token, apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  try {
    const w = await asCaller('admin_whoami', {});
    if (!w.ok) return json(403, { error: 'staff only' });
    const me = (await w.json()) as { role?: string };
    if (me.role !== 'owner') return json(403, { error: 'only owners can invite staff' });
  } catch { return json(502, { error: 'could not check your access' }); }

  // 2) Invite the email (service role, server-side only). 422 = the account already exists, which is fine.
  let invited = false;
  try {
    const r = await fetchImpl(sbUrl + '/auth/v1/invite', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + service, apikey: service, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, data: { invited_as: 'hybrd_staff' }, ...(env('INVITE_REDIRECT') ? { redirect_to: env('INVITE_REDIRECT') } : {}) }),
    });
    if (r.ok) invited = true;
    else if (r.status !== 422) return json(502, { error: 'could not send the invite' });
  } catch { return json(502, { error: 'could not send the invite' }); }

  // 3) Add to staff AS THE CALLER, so the owner check, last-owner rules and the moderation log all apply.
  try {
    const a = await asCaller('admin_add_staff', { p_email: email, p_role: role });
    if (!a.ok) { const e = (await a.json().catch(() => ({}))) as { message?: string }; return json(400, { error: e.message || 'could not add to staff' }); }
  } catch { return json(502, { error: 'could not add to staff' }); }
  return json(200, { ok: true, invited });
}

// Unwired production AI authorization policy. No network or storage access here.
// Dependencies must be server-only, authoritative adapters; never request claims.
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const deny = (status, error) => ({ ok: false, status, error });
const origin = 'https://www.getsocialrush.com';

export function createProductionAiAuth({ verifySession, readProfile, isSessionActive, env = () => process.env, now = () => Date.now() }) {
  return async function authorize(request) {
    // No route is wired to this policy. Explicit production enablement is required.
    const config = env();
    if (config.SOCIALRUSH_PRODUCTION_AI !== '1' || config.VERCEL_ENV !== 'production') return deny(404, 'NOT_FOUND');
    if (new URL(request.url).origin !== origin) return deny(404, 'NOT_FOUND');
    if (request.method !== 'POST') return deny(405, 'METHOD_NOT_ALLOWED');
    if (request.headers.get('origin') !== origin || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return deny(403, 'REQUEST_ORIGIN_OR_TYPE');
    try {
      // Adapter must cryptographically verify the token and fetch the current user.
      const session = await verifySession();
      if (!session || !uuid(session.userId) || !uuid(session.sessionId) || session.permanent !== true || !Number.isSafeInteger(session.expiresAt) || session.expiresAt <= Math.floor(now() / 1000)) return deny(401, 'AUTH_REQUIRED');
      const actorId = session.userId;
      // A separate authoritative check must confirm this exact session is active.
      if (await isSessionActive({ userId: actorId, sessionId: session.sessionId }) !== true) return deny(401, 'AUTH_REQUIRED');
      const profile = await readProfile(actorId);
      if (!profile || profile.id !== actorId || profile.is_blocked !== false || profile.role !== 'user') return deny(403, 'ACCESS_DENIED');
      return { ok: true, actor: Object.freeze({ userId: actorId, sessionId: session.sessionId, role: 'customer' }) };
    } catch {
      return deny(503, 'AUTH_UNAVAILABLE');
    }
  };
}

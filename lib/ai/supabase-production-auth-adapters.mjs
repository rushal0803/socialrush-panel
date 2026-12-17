// Unwired, server-only integration candidate; no client creation or network on import.
// A trusted server caller must supply a cookie-aware Supabase client and an
// authoritative session verifier (including configured lifetime/inactivity policy).
export function createSupabaseProductionAuthAdapters({client, verifyActiveSession}) {
  if (!client || typeof verifyActiveSession !== 'function') throw new TypeError('AUTH_ADAPTER_CONFIGURATION');
  return {
    async verifySession() {
      // getSession supplies a token only: never use its unverified user object.
      const session = await client.auth.getSession();
      const token = session.data?.session?.access_token;
      if (session.error || typeof token !== 'string' || !token) return null;
      const verified = await client.auth.getClaims(token);
      const claims = verified.data?.claims;
      if (verified.error || !claims || claims.role !== 'authenticated' || claims.is_anonymous !== false || typeof claims.sub !== 'string' || typeof claims.session_id !== 'string' || !Number.isSafeInteger(claims.exp)) return null;
      const current = await client.auth.getUser(token);
      const user = current.data?.user;
      if (current.error || !user || user.id !== claims.sub || user.is_anonymous !== false) return null;
      return {userId:claims.sub,sessionId:claims.session_id,expiresAt:claims.exp,permanent:true};
    },
    async isSessionActive({userId,sessionId}) {
      return (await verifyActiveSession({userId,sessionId})) === true;
    },
    async readProfile(userId) {
      const result = await client.from('profiles').select('id,role,is_blocked').eq('id',userId).maybeSingle();
      if (result.error) throw new Error('PROFILE_UNAVAILABLE');
      return result.data;
    }
  };
}

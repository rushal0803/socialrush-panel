import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { createAdminClient } from "@/lib/supabase/admin";
import { verifyFinancialSession } from "@/lib/ai/financial-actor-verifier.mjs";

export async function verifyFinancialAdminSession(
  client: Awaited<ReturnType<typeof createClient>>,
  adminClient: ReturnType<typeof createAdminClient>,
  expectedUserId: string,
): Promise<{ ok: boolean; status: number; actor?: { userId: string; sessionId: string; role: string }; policy?: { maxAgeSeconds: number; idleSeconds: number } }> {
  return verifyFinancialSession({ client, adminClient, expectedUserId });
}

import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createMockApi, mockApiEnabled } from "@/lib/ai/mock-api.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The handler's gate executes BEFORE this adapter. No production auth call.
const handle = createMockApi({
  enabled: mockApiEnabled,
  authorize: async () => {
    const db = await createClient();
    const { data, error } = await db.auth.getUser();
    if (error || !data.user) return null;
    const { data: profile, error: profileError } = await db.from("profiles")
      .select("id,is_blocked").eq("id", data.user.id).maybeSingle();
    if (profileError) throw new Error("PROFILE_UNAVAILABLE");
    return { id: data.user.id, blocked: profile?.id !== data.user.id || profile.is_blocked !== false };
  },
});

export async function POST(request: Request) {
  return handle(request);
}

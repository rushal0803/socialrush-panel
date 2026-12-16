import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { verifyFinancialAdminSession } from "@/lib/security/financial-session";
import { isUuid, requireJson, requireSameOrigin } from "@/lib/security/request";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const originError = requireSameOrigin(request); if (originError) return originError;
  const jsonError = requireJson(request); if (jsonError) return jsonError;
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user || user.is_anonymous !== false) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const financialAuth = await verifyFinancialAdminSession(supabase, admin, user.id);
  if (!financialAuth.ok) return NextResponse.json({ error: "Financial authorization unavailable" }, { status: financialAuth.status });
  const body = await request.json().catch(() => null) as { transactionId?: string } | null;
  if (!body?.transactionId || !isUuid(body.transactionId)) return NextResponse.json({ error: "Transaction ID is required" }, { status: 422 });
  // Never dispatch an external refund until a durable reservation and recovery
  // path has been installed and verified. No provider request or ledger write.
  return NextResponse.json({ error: "Refund reconciliation required before provider dispatch." }, { status: 503 });
}

import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Temporary QA-only diagnostic. Remove before promoting/merging any production release.
// No user records, secret values, DB URLs or raw service records are returned.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const QA_REF = "imcysruvfjsexdppxcwc";
const QA_BRANCH = "test/qa-checkout-no-egress-gate-20261122";
const MARKER_IDS = [43, 44, 45]; // Exist only in QA, verified against production read-only.
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

function isQaConfiguration() {
  if (process.env.VERCEL_ENV !== "preview" ||
      process.env.VERCEL_GIT_COMMIT_REF !== QA_BRANCH ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== `https://${QA_REF}.supabase.co`) return false;
  try {
    const db = new URL(process.env.DATABASE_URL || "");
    const direct = db.hostname === `db.${QA_REF}.supabase.co`;
    const pooler = db.hostname.endsWith(".pooler.supabase.com") &&
      decodeURIComponent(db.username) === `postgres.${QA_REF}`;
    return ["postgres:", "postgresql:"].includes(db.protocol) && (direct || pooler);
  } catch {
    return false;
  }
}

export async function GET() {
  if (process.env.VERCEL_ENV !== "preview" ||
      process.env.VERCEL_GIT_COMMIT_REF !== QA_BRANCH) {
    return NextResponse.json({ status: "not_found" }, { status: 404, headers });
  }
  if (!isQaConfiguration()) {
    return NextResponse.json({ status: "isolation_unverified" }, { status: 503, headers });
  }
  try {
    const { count, error } = await createAdminClient()
      .from("services")
      .select("id", { head: true, count: "exact" })
      .in("id", MARKER_IDS);
    if (error || count !== MARKER_IDS.length) {
      return NextResponse.json({ status: "isolation_unverified" }, { status: 503, headers });
    }
    return NextResponse.json(
      { status: "ok", isolated_qa_data_read: true },
      { headers },
    );
  } catch {
    return NextResponse.json({ status: "isolation_unverified" }, { status: 503, headers });
  }
}

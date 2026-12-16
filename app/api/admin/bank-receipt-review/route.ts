import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/admin/require-admin-api";
import { rateLimit } from "@/lib/security/request";
import { createCanaraSyntheticPdf } from "@/lib/admin/canara-synthetic-pdf-fixture.mjs";
import { reviewCanaraSyntheticLayout } from "@/lib/admin/canara-epassbook-layout-review.mjs";
import { spawnSync } from "node:child_process";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const denied = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
function enabled(request: NextRequest) {
  // No hosted access, even with a mistakenly enabled flag.
  return !process.env.VERCEL && process.env.NODE_ENV !== "production" &&
    process.env.SOCIALRUSH_CANARA_LOCAL_FIXTURE === "1" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname);
}
export async function GET(request: NextRequest) {
  if (!enabled(request)) return denied("Not found", 404);
  const auth = await requireAdminApi();
  if ("response" in auth) return auth.response;
  return new NextResponse(new Uint8Array(createCanaraSyntheticPdf()), { headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="canara-synthetic-fixture.pdf"' } });
}
export async function POST(request: NextRequest) {
  if (!enabled(request)) return denied("Not found", 404);
  const origin = request.headers.get("origin");
  if (origin !== request.nextUrl.origin) return denied("Invalid request origin", 403);
  const auth = await requireAdminApi();
  if ("response" in auth) return auth.response;
  const limited = rateLimit(request, "canara-local-fixture", 3, 60_000, auth.user.id);
  if (limited) return limited;
  if (request.headers.get("content-type")?.toLowerCase() !== "application/pdf") return denied("PDF required", 415);
  const expected = createCanaraSyntheticPdf();
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) !== expected.length)) return denied("Only the provided synthetic fixture is accepted", 422);
  if (!request.body) return denied("PDF required", 422);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > expected.length) { await reader.cancel(); return denied("Only the provided synthetic fixture is accepted", 413); }
      chunks.push(value);
    }
  } catch { return denied("Invalid upload", 422); }
  finally { reader.releaseLock(); }
  const pdf = Buffer.concat(chunks, received);
  if (pdf.length !== expected.length || !timingSafeEqual(pdf, expected)) return denied("Only the provided synthetic fixture is accepted", 422);
  // The executable never receives arbitrary uploaded bytes; it receives our own exact fixture.
  const result = spawnSync("pdftotext", ["-layout", "-enc", "UTF-8", "-", "-"], { input: expected, encoding: "utf8", timeout: 10000, maxBuffer: 2097152, windowsHide: true });
  if (result.error || result.status !== 0 || result.signal) return denied("Local fixture extractor unavailable", 503);
  const review = reviewCanaraSyntheticLayout(result.stdout);
  if (!review.ok) return denied("Synthetic review could not be completed", 422);
  return NextResponse.json({ review }, { headers });
}

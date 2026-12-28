import "server-only";
import { type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/admin/require-admin-api";
import { rateLimit } from "@/lib/security/request";
import { createCanaraLocalReviewHandler } from "@/lib/admin/canara-local-review-handler.mjs";
import { spawnSync } from "node:child_process";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const handle = createCanaraLocalReviewHandler({
  authorize: requireAdminApi,
  limit: (request: NextRequest, subject: string) => Boolean(rateLimit(request, "canara-local-fixture", 3, 60_000, subject)),
  extract: (pdf: Buffer) => {
    const result = spawnSync("pdftotext", ["-layout", "-enc", "UTF-8", "-", "-"], { input: pdf, encoding: "utf8", timeout: 10000, maxBuffer: 2097152, windowsHide: true });
    if (result.error || result.status !== 0 || result.signal) throw new Error("Local fixture extractor unavailable");
    return result.stdout;
  },
});
export async function GET(request: NextRequest) { return handle(request); }
export async function POST(request: NextRequest) { return handle(request); }

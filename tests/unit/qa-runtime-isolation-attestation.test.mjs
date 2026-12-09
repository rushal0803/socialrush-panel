import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync("app/api/qa/isolation-attestation/route.ts", "utf8");

test("QA-only runtime identity diagnostic refuses production deployments", () => {
  assert.match(route, /VERCEL_ENV !== "preview"/);
  assert.match(route, /VERCEL_GIT_COMMIT_REF !== QA_BRANCH/);
  assert.match(route, /NEXT_PUBLIC_SUPABASE_URL !==/);
  assert.match(route, /db\.hostname\.endsWith\("\.pooler\.supabase\.com"\)/);
  assert.match(route, /createAdminClient\(\)/);
  assert.match(route, /\.in\("id", MARKER_IDS\)/);
  assert.match(route, /count !== MARKER_IDS\.length/);
  assert.match(route, /head: true, count: "exact"/);
  assert.match(route, /Cache-Control": "no-store"/);
});

test("QA runtime diagnostic is read-only and has no payment/provider egress", () => {
  assert.match(route, /export async function GET\(\)/);
  assert.doesNotMatch(route, /export async function POST\(/);
  assert.doesNotMatch(route, /\bfetch\s*\(|\.insert\s*\(|\.update\s*\(|\.delete\s*\(|\.upsert\s*\(|\.rpc\s*\(|\.invoke\s*\(/);
  assert.doesNotMatch(route, /SELECT\s+\*/i);
});

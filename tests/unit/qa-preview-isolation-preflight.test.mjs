import test from "node:test";
import assert from "node:assert/strict";
import { checkQaPreviewIsolation } from "../../scripts/qa-preview-isolation-preflight.mjs";

const qa = "imcysruvfjsexdppxcwc";
const prod = "valclbfoassmfyixwnyv";
const branch = "test/qa-checkout-no-egress-gate-20261122";
const valid = {
  VERCEL: "1", VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: branch,
  NEXT_PUBLIC_SUPABASE_URL: `https://${qa}.supabase.co`,
  DATABASE_URL: `postgresql://postgres.${qa}:synthetic-password@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`,
};

test("accepts QA preview with QA pooler", () => {
  assert.equal(checkQaPreviewIsolation(valid), "configuration-matched");
});
test("accepts QA direct database host", () => {
  assert.equal(checkQaPreviewIsolation({ ...valid, DATABASE_URL: `postgres://postgres:synthetic@db.${qa}.supabase.co:5432/postgres` }), "configuration-matched");
});
test("skips local/CI fixture builds", () => {
  assert.equal(checkQaPreviewIsolation({ NEXT_PUBLIC_SUPABASE_URL: "http://localhost:3001" }), "skipped-offline");
});
for (const [name, altered] of [
  ["production Vercel target", { VERCEL_ENV: "production" }],
  ["unknown Vercel branch", { VERCEL_GIT_COMMIT_REF: "main" }],
  ["missing Vercel branch", { VERCEL_GIT_COMMIT_REF: "" }],
  ["production Supabase REST URL", { NEXT_PUBLIC_SUPABASE_URL: `https://${prod}.supabase.co` }],
  ["production direct Postgres URL", { DATABASE_URL: `postgres://postgres:secret@db.${prod}.supabase.co/postgres` }],
  ["production pooler username", { DATABASE_URL: `postgres://postgres.${prod}:secret@aws-0-ap-south-1.pooler.supabase.com/postgres` }],
  ["spoofed QA name in DB password", { DATABASE_URL: `postgres://postgres.${prod}:${qa}@aws-0-ap-south-1.pooler.supabase.com/postgres` }],
  ["unrelated DB URL", { DATABASE_URL: "postgres://postgres:fake@other.example.com/postgres" }],
  ["missing database", { DATABASE_URL: "" }],
]) {
  test(`blocks ${name}`, () => {
    assert.throws(() => checkQaPreviewIsolation({ ...valid, ...altered }), /QA preview isolation preflight BLOCKED/);
  });
}

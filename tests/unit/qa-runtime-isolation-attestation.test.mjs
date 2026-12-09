import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

// Hosted QA-only attestation returned HTTP 200 on tested commit ab95e5a.
// It must never be present in the release candidate after completion.
test("temporary QA runtime attestation endpoint is absent from release candidate", () => {
  assert.equal(existsSync("app/api/qa/isolation-attestation/route.ts"), false);
});

test("release still verifies QA-only preview database identity at build time", () => {
  const preflight = readFileSync("scripts/qa-preview-isolation-preflight.mjs", "utf8");
  assert.match(preflight, /QA_REF = "imcysruvfjsexdppxcwc"/);
  assert.match(preflight, /PREVIEW_ONLY/);
  assert.match(preflight, /DATABASE_PROJECT_MISMATCH/);
  assert.match(preflight, /SUPABASE_PROJECT_MISMATCH/);
});

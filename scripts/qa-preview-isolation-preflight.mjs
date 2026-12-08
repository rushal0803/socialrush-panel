// QA-branch-only, read-only deployment configuration guard.
// This script never prints, transmits, or writes any environment variable value.
import { pathToFileURL } from "node:url";

const QA_REF = "imcysruvfjsexdppxcwc";
const QA_BRANCH = "test/qa-checkout-no-egress-gate-20261122";

function block(reason) {
  throw new Error(`QA preview isolation preflight BLOCKED (${reason}). Values redacted.`);
}

export function checkQaPreviewIsolation(env) {
  const isVercel = env.VERCEL === "1" || Boolean(env.VERCEL_ENV);
  if (!isVercel) return "skipped-offline";

  // Even on the separate QA project, never allow this draft to be built as production.
  if (env.VERCEL_ENV !== "preview") block("PREVIEW_ONLY");
  if (env.VERCEL_GIT_COMMIT_REF !== QA_BRANCH) block("QA_BRANCH_REQUIRED");

  let api;
  try { api = new URL(env.NEXT_PUBLIC_SUPABASE_URL); }
  catch { block("SUPABASE_URL_MISSING_OR_INVALID"); }
  if (api.protocol !== "https:" || api.hostname !== `${QA_REF}.supabase.co` ||
      api.username || api.password || (api.pathname !== "/" && api.pathname !== "")) {
    block("SUPABASE_PROJECT_MISMATCH");
  }

  let database;
  try { database = new URL(env.DATABASE_URL); }
  catch { block("DATABASE_URL_MISSING_OR_INVALID"); }
  if (!["postgres:", "postgresql:"].includes(database.protocol)) block("DATABASE_SCHEME_MISMATCH");

  const direct = database.hostname === `db.${QA_REF}.supabase.co`;
  const pooler = database.hostname.endsWith(".pooler.supabase.com") &&
    decodeURIComponent(database.username) === `postgres.${QA_REF}`;
  if (!direct && !pooler) block("DATABASE_PROJECT_MISMATCH");

  return "configuration-matched";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = checkQaPreviewIsolation(process.env);
    console.log(result === "configuration-matched"
      ? "QA preview configuration PASS: public API and database URL identify isolated QA; this is not a live connection test."
      : "QA preview configuration check skipped in local/offline build.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

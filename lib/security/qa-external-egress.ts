/**
 * Fail closed on outbound payment/provider/email traffic in hosted previews,
 * and whenever application config points to the isolated QA Supabase project.
 * Production and synthetic localhost CI retain their existing behavior.
 *
 * No credentials or environment variable values are logged.
 */
type QaEnvironment = {
  VERCEL_ENV?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
};

const QA_SUPABASE_URL = "https://imcysruvfjsexdppxcwc.supabase.co";

function currentEnvironment(): QaEnvironment {
  return {
    VERCEL_ENV: process.env.VERCEL_ENV,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  };
}

export function isIsolatedQaEgressBlocked(env: QaEnvironment = currentEnvironment()): boolean {
  return env.VERCEL_ENV === "preview" ||
    env.NEXT_PUBLIC_SUPABASE_URL === QA_SUPABASE_URL;
}

export function assertNoQaExternalEgress(service: string, env: QaEnvironment = currentEnvironment()): void {
  if (isIsolatedQaEgressBlocked(env)) {
    throw new Error(`QA_EXTERNAL_EGRESS_BLOCKED: ${service}. No external provider request was made.`);
  }
}

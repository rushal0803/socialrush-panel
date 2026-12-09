import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  assertNoQaExternalEgress,
  isIsolatedQaEgressBlocked,
} from "../../lib/security/qa-external-egress.ts";

const qa = "https://imcysruvfjsexdppxcwc.supabase.co";
const prod = "https://valclbfoassmfyixwnyv.supabase.co";
const read = path => readFileSync(path, "utf8");

test("QA preview fails closed regardless of which backend URL is configured", () => {
  assert.equal(isIsolatedQaEgressBlocked({ VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: qa }), true);
  assert.equal(isIsolatedQaEgressBlocked({ VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: prod }), true);
  assert.throws(
    () => assertNoQaExternalEgress("cashfree", { VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: prod }),
    /QA_EXTERNAL_EGRESS_BLOCKED/,
  );
});

test("QA backend URL remains protected even if environment label is wrong", () => {
  assert.throws(
    () => assertNoQaExternalEgress("resend", { VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: qa }),
    /QA_EXTERNAL_EGRESS_BLOCKED/,
  );
});

test("production and isolated localhost CI keep their normal behavior", () => {
  assert.equal(isIsolatedQaEgressBlocked({ VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: prod }), false);
  assert.equal(isIsolatedQaEgressBlocked({ NEXT_PUBLIC_SUPABASE_URL: "http://localhost:3001" }), false);
  assert.doesNotThrow(() => assertNoQaExternalEgress("cashfree", { VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: prod }));
});

test("payment SDK calls guard before making any outbound request", () => {
  for (const [path, method] of [
    ["lib/payments/cashfree.ts", "cashfreeRequest"],
    ["lib/payments/razorpay.ts", "razorpayRequest"],
  ]) {
    const source = read(path);
    const body = source.slice(source.indexOf("export async function " + method));
    assert.match(body.slice(0, 180), /assertNoQaExternalEgress/);
    assert.ok(body.indexOf("assertNoQaExternalEgress") < body.indexOf("fetch("));
  }
});

test("all known customer, order-notification and CRM Resend paths have guards", () => {
  const email = read("lib/email/service.ts");
  assert.match(email, /async function deliver\([^]*?assertNoQaExternalEgress\("customer_email"\)/);
  assert.match(email, /export async function processCustomerEmailEvents\([^]*?assertNoQaExternalEgress\("customer_email_worker"\)/);
  const notices = read("lib/orders/notification-delivery.ts");
  assert.ok(notices.indexOf('assertNoQaExternalEgress("order_notification_email")') < notices.indexOf("new Resend("));
  const crm = read("lib/crm/resend.ts");
  for (const guard of ["resend", "crm_outreach", "crm_outreach_autopilot"]) {
    assert.ok(crm.includes('assertNoQaExternalEgress("' + guard + '")'));
  }
  assert.ok(crm.indexOf('assertNoQaExternalEgress("resend")') < crm.indexOf("new Resend("));
});

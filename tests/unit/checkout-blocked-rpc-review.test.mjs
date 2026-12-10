import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sql = readFileSync("docs/release/sql/checkout-custom-intent-blocked-account-REVIEW-ONLY.sql", "utf8");

test("blocked-account RPC patch is explicitly review-only and preserves API shape", () => {
  assert.match(sql, /REVIEW ONLY - DO NOT EXECUTE/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.checkout_custom_intent_with_wallet\(p_intent_id uuid, p_client_request_id text, p_service_code text, p_quantity integer, p_link text\)/);
  assert.match(sql, /SECURITY DEFINER/);
  assert.match(sql, /SET search_path TO 'public'/);
  assert.doesNotMatch(sql, /\b(?:REVOKE|GRANT|DROP)\s+(?:ALL|EXECUTE|FUNCTION)/i);
});

test("blocked-account guard precedes wallet and order writes", () => {
  const start = sql.indexOf("if v_user_id is null");
  const guard = sql.indexOf("if exists (select 1 from public.profiles");
  const blocked = sql.indexOf("is_blocked = true", guard);
  const reject = sql.indexOf("raise exception 'Account blocked'", guard);
  const charge = sql.indexOf("update public.profiles", guard);
  const order = sql.indexOf("insert into public.orders", guard);
  assert.ok(start >= 0 && guard > start && blocked > guard && reject > blocked);
  assert.ok(charge > reject && order > charge);
});

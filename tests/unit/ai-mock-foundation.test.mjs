import assert from "node:assert/strict";
import test from "node:test";
import { createMockFoundation } from "../../lib/ai/mock-foundation.mjs";
const env = { NODE_ENV: "test", SOCIALRUSH_AI_MODE: "mock" };
const input = { requestId: "req1", tool: "caption", language: "hinglish", topic: "Bakery" };
test("disabled by default and in hosted production", () => {
  assert.throws(() => createMockFoundation({ NODE_ENV: "test" }), /MOCK_MODE_DISABLED/);
  assert.throws(() => createMockFoundation({ ...env, VERCEL_ENV: "production" }), /MOCK_MODE_DISABLED/);
  assert.throws(() => createMockFoundation({ ...env, NODE_ENV: "production" }), /MOCK_MODE_DISABLED/);
});
test("requires identity and validates input", () => {
  const f = createMockFoundation(env);
  assert.throws(() => f.generate("", input), /AUTH_REQUIRED/);
  assert.throws(() => f.generate("a", {...input, tool: "unknown"}), /INVALID_TOOL/);
  assert.throws(() => f.generate("a", {...input, topic: "x".repeat(501)}), /INVALID_INPUT/);
  assert.equal(f.usage("a").used, 0);
});
test("generation replay is free, conflicts rejected, accounts isolated", () => {
  const f = createMockFoundation(env);
  const first = f.generate("a", input);
  assert.equal(first.mock, true);
  assert.equal(first.providerCostPaise, 0);
  assert.equal(f.generate("a", input), first);
  assert.throws(() => f.generate("a", {...input, topic: "other"}), /IDEMPOTENCY_CONFLICT/);
  assert.equal(f.usage("a").used, 1);
  assert.equal(f.usage("b").used, 0);
  assert.notEqual(f.generate("b", input), first);
});
test("per-account and global quotas fail closed", () => {
  const f = createMockFoundation(env, {maxGenerations: 11});
  for (let i=0;i<10;i++) f.generate("a", {...input, requestId:"r"+i});
  assert.throws(() => f.generate("a", input), /QUOTA_EXCEEDED/);
  f.generate("b", input);
  assert.throws(() => f.generate("c", input), /QUOTA_EXCEEDED/);
});
test("mock payment never charges and only upgrades on success", () => {
  const f = createMockFoundation(env);
  const failed = f.simulatePayment("a", {eventId:"e1", plan:"creator", outcome:"failed"});
  assert.equal(failed.plan, "free");
  const good = {eventId:"e2", plan:"creator", outcome:"success"};
  const receipt = f.simulatePayment("a", good);
  assert.equal(receipt.chargedPaise, 0);
  assert.equal(f.simulatePayment("a", good), receipt);
  assert.throws(() => f.simulatePayment("b", good), /IDEMPOTENCY_CONFLICT/);
  assert.equal(f.usage("a").limit, 150);
  assert.equal(f.usage("b").plan, "free");
});
test("network remains unused by mock providers", () => {
  const old = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("unexpected network"); };
  try {
    const f = createMockFoundation(env);
    f.generate("a", input);
    f.simulatePayment("a", {eventId:"e3", plan:"business", outcome:"success"});
  } finally { globalThis.fetch = old; }
});

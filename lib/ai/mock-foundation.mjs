// Phase 1A: isolated, in-memory fixtures. No network, database, or payment SDK.
const PLANS = Object.freeze({ free: 10, creator: 150, business: 300, agency: 600 });
const TOOLS = Object.freeze(["caption", "bio", "reel-script", "content-calendar", "growth-plan"]);
const LANGUAGES = Object.freeze(["en", "hi", "hinglish"]);
const key = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value);
function assert(condition, message) { if (!condition) throw new Error(message); }
function text(value, limit) {
  assert(typeof value === "string" && value.trim().length > 0 && value.length <= limit, "INVALID_INPUT");
  return value.trim();
}
export function createMockFoundation(env = process.env, { maxGenerations = 100 } = {}) {
  // Explicit opt-in. A hosted production environment always fails closed.
  assert(env.SOCIALRUSH_AI_MODE === "mock" &&
    env.VERCEL_ENV !== "production" &&
    (env.NODE_ENV === "test" || env.NODE_ENV === "development" || env.VERCEL_ENV === "preview"),
    "MOCK_MODE_DISABLED");
  assert(Number.isSafeInteger(maxGenerations) && maxGenerations > 0 && maxGenerations <= 10000, "INVALID_BUDGET");
  const accounts = new Map(), generated = new Map(), payments = new Map();
  let total = 0;
  function account(actor) {
    assert(key(actor), "AUTH_REQUIRED");
    if (!accounts.has(actor)) accounts.set(actor, { plan: "free", used: 0 });
    return accounts.get(actor);
  }
  function generate(actor, input) {
    const a = account(actor);
    assert(input && typeof input === "object" && key(input.requestId), "INVALID_REQUEST");
    assert(TOOLS.includes(input.tool) && LANGUAGES.includes(input.language), "INVALID_TOOL");
    const topic = text(input.topic, 500);
    const id = actor + ":" + input.requestId;
    const fingerprint = JSON.stringify([input.tool, input.language, topic]);
    const previous = generated.get(id);
    if (previous) {
      assert(previous.fingerprint === fingerprint, "IDEMPOTENCY_CONFLICT");
      return previous.result;
    }
    assert(a.used < PLANS[a.plan] && total < maxGenerations, "QUOTA_EXCEEDED");
    // Intentionally static, clearly labeled output. Never claims to be real AI.
    const result = Object.freeze({ mock: true, tool: input.tool, language: input.language,
      content: "[MOCK ONLY] " + input.tool + " fixture for: " + topic, providerCostPaise: 0 });
    a.used++; total++;
    generated.set(id, { fingerprint, result });
    return result;
  }
  function simulatePayment(actor, input) {
    const a = account(actor);
    assert(input && key(input.eventId) && Object.hasOwn(PLANS, input.plan) &&
      input.plan !== "free" && ["success", "failed"].includes(input.outcome), "INVALID_PAYMENT_FIXTURE");
    const fingerprint = JSON.stringify([actor, input.plan, input.outcome]);
    const previous = payments.get(input.eventId);
    if (previous) {
      assert(previous.fingerprint === fingerprint, "IDEMPOTENCY_CONFLICT");
      return previous.result;
    }
    // Fixture-only entitlement: no real billing status, money, or wallet changes.
    if (input.outcome === "success") a.plan = input.plan;
    const result = Object.freeze({ mock: true, status: input.outcome, plan: a.plan, chargedPaise: 0 });
    payments.set(input.eventId, { fingerprint, result });
    return result;
  }
  function usage(actor) {
    const a = account(actor);
    return Object.freeze({ mock: true, plan: a.plan, used: a.used, limit: PLANS[a.plan] });
  }
  return Object.freeze({ generate, simulatePayment, usage });
}

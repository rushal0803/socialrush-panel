import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sql = readFileSync("supabase/migrations/202610110001_admin_manual_wallet_atomic_review.sql", "utf8");
const actions = readFileSync("app/admin/actions.ts", "utf8");
const review = actions.slice(actions.indexOf("export async function reviewManualWalletPayment"), actions.indexOf("export async function updateTransactionStatus"));

test("manual deposit review supports all three methods", () => {
  for (const method of ["manual_upi", "manual_bank_transfer", "manual_usdt_trc20"]) {
    assert.ok(sql.includes(method), method);
  }
});
test("only service role can invoke atomic review RPC", () => {
  assert.ok(sql.includes("coalesce(auth.jwt()->>'role', '') <> 'service_role'"));
  assert.match(sql, /revoke all on function public\.admin_review_manual_wallet_payment\(uuid,text,text,text\) from anon, authenticated/);
  assert.match(sql, /grant execute on function public\.admin_review_manual_wallet_payment\(uuid,text,text,text\) to service_role/);
});
test("wallet balance update and transaction status share one locked transaction", () => {
  assert.match(sql, /for update/);
  assert.match(sql, /v_payment\.status\s*<>\s*'pending'/);
  assert.match(sql, /balance\s*=\s*balance\s*\+\s*v_payment\.amount/);
  assert.match(sql, /status=case when p_decision='approve' then 'completed' else 'failed' end/);
  assert.match(sql, /if not found then raise exception 'Wallet profile missing'/);
});
test("approval rejects non-positive deposit amounts", () => {
  assert.match(sql, /v_payment\.amount is null or v_payment\.amount <= 0/);
  assert.match(sql, /raise exception 'Invalid deposit amount'/);
});
test("transaction ID and review evidence are required", () => {
  assert.match(sql, /upper\(trim\(p_verified_transaction_id\)\)\s*<>\s*upper\(coalesce\(v_payment\.provider_payment_id,''\)\)/);
  assert.match(sql, /admin_review_evidence/);
  assert.match(sql, /admin_reviewed_at/);
});
test("manual wallet approval fails closed before legacy RPC; rejection only", () => {
  assert.match(review, /await requireAdmin\(\)/);
  const guard=review.indexOf('if (decision === "approve")');
  const rpc=review.indexOf('adminSupabase.rpc("admin_review_manual_wallet_payment"');
  assert.ok(guard>=0 && rpc>guard);
  assert.match(review.slice(guard,rpc),/throw new Error\("Payment approval is on hold/);
  assert.match(review.slice(rpc),/p_decision: "reject"/);
  assert.match(review.slice(rpc),/p_verified_transaction_id: ""/);
  assert.doesNotMatch(review,/receiptVerified|\.from\("transactions"\)\.update/);
});


test("legacy admin order form cannot bypass pending payment verification", () => {
  const actions = readFileSync("app/admin/actions.ts", "utf8");
  const legacy = actions.slice(actions.indexOf("export async function updateOrder("), actions.indexOf("export async function adjustBalance("));
  assert.match(legacy, /payment_status/);
  assert.match(legacy, /verification_pending/);
  assert.match(legacy, /\["pending", "cancelled", "failed"\]\.includes\(nextStatus\)/);
});


test("manual order approval cannot mark paid without trusted settlement", () => {
  const route = readFileSync("app/api/admin/orders/[id]/status/route.ts", "utf8");
  const ui = readFileSync("components/admin/AdminPendingPaymentVerification.tsx", "utf8");
  const guard=route.indexOf('if (awaitingPaymentVerification && status === "processing")');
  const write=route.indexOf('.update(update)');
  assert.ok(guard>=0 && write>guard);
  assert.match(route.slice(guard,write),/status: 503/);
  assert.doesNotMatch(route,/update\.payment_status = "paid"|receiptVerified|manual-upi-payment-completed/);
  assert.match(route,/\.eq\("payment_status", currentOrder\.payment_status\)/);
  assert.match(ui,/Approval unavailable/);
  assert.doesNotMatch(ui,/fetch\(|receiptVerified/);
});

test("wallet admin screens show hold and offer rejection only", () => {
  for(const path of ["app/admin/transactions/page.tsx","app/admin/payments/page.tsx"]){
    const ui=readFileSync(path,"utf8");
    assert.match(ui,/Approval on hold: trusted receipt settlement required/);
    assert.doesNotMatch(ui,/name="receiptVerified"|value="approve"/);
    assert.match(ui,/value="reject"/);
  }
  assert.match(review,/user\.id/);
  assert.match(review,/adminSupabase\.rpc\("admin_review_manual_wallet_payment"/);
});


test("manual payment blocks zero-rate and inactive services before wallet application", () => {
  const route = readFileSync("app/api/orders/manual-upi/route.ts", "utf8");
  const serviceGuard = route.indexOf('if (!service || service.status !== "active"');
  const walletApplication = route.indexOf('admin.rpc("submit_manual_payment_order_atomic"');
  assert.ok(serviceGuard >= 0 && walletApplication > serviceGuard, "service eligibility must be checked before wallet application");
  const guard = route.slice(serviceGuard, route.indexOf("return NextResponse.json", serviceGuard));
  assert.match(guard, /service\.is_active !== true/);
  assert.match(guard, /Number\.isFinite\(Number\(service\.rate\)\)/);
  assert.match(guard, /Number\(service\.rate\) <= 0/);
});

test("manual payment validates quantity bounds before wallet application", () => {
  const route = readFileSync("app/api/orders/manual-upi/route.ts", "utf8");
  const quantityGuard = route.indexOf("if (!Number.isSafeInteger(requestedQuantity)");
  const walletApplication = route.indexOf('admin.rpc("submit_manual_payment_order_atomic"');
  assert.ok(quantityGuard >= 0 && walletApplication > quantityGuard);
  const guard = route.slice(quantityGuard, route.indexOf("return NextResponse.json", quantityGuard));
  assert.match(guard, /Number\.isSafeInteger\(Number\(service\.min\)\)/);
  assert.match(guard, /Number\.isSafeInteger\(Number\(service\.max\)\)/);
  assert.match(guard, /requestedQuantity < Number\(service\.min\)/);
  assert.match(guard, /requestedQuantity > Number\(service\.max\)/);
});


test("checkout intent validates live catalog price before creating an order intent", () => {
  const route = readFileSync("app/api/checkout/intent/route.ts", "utf8");
  const livePricing = route.indexOf("totalPaise = Math.round((requestedQuantity * Number(matchedService.rate) * 100) / 1000)");
  const invalidTotal = route.indexOf("if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0)");
  const adminClient = route.indexOf("const admin = createAdminClient", invalidTotal);
  assert.ok(livePricing >= 0 && invalidTotal > livePricing && adminClient > invalidTotal, "live price must be checked before privileged intent creation");
  assert.match(route.slice(invalidTotal, adminClient), /Calculated total is invalid for this quantity/);
});


test("package catalog never publishes zero-rate or malformed live service tiers", () => {
  const catalog = readFileSync("lib/package-catalog.server.ts", "utf8");
  assert.match(catalog, /\.eq\("status", "active"\)\.eq\("is_active", true\)\.eq\("accepts_new_orders", true\)/);
  assert.match(catalog, /row\.health_status === "paused"/);
  assert.match(catalog, /!Number\.isFinite\(rate\) \|\| rate <= 0/);
  assert.match(catalog, /!Number\.isSafeInteger\(min\) \|\| min <= 0/);
  assert.match(catalog, /!Number\.isSafeInteger\(max\) \|\| max < min/);
});


test("manual payment rejects malformed intent totals before wallet application", () => {
  const route = readFileSync("app/api/orders/manual-upi/route.ts", "utf8");
  const totalGuard = route.indexOf('if (intent.currency !== "INR"');
  const walletApplication = route.indexOf('admin.rpc("submit_manual_payment_order_atomic"');
  assert.ok(totalGuard >= 0 && walletApplication > totalGuard);
  assert.match(route.slice(totalGuard, route.indexOf("return NextResponse.json", totalGuard)), /!Number\.isSafeInteger\(Number\(intent\.total_paise\)\)/);
});


test("manual checkout rejects fractional-paise wallet amounts", () => {
  const route = readFileSync("app/api/orders/manual-upi/route.ts", "utf8");
  const validation = route.indexOf("if (!Number.isFinite(expectedWalletApplied)");
  const walletApplication = route.indexOf('admin.rpc("submit_manual_payment_order_atomic"');
  assert.ok(validation >= 0 && walletApplication > validation);
  assert.match(route.slice(validation, route.indexOf("return NextResponse.json", validation)), /Math\.abs\(expectedWalletApplied \* 100 - Math\.round\(expectedWalletApplied \* 100\)\) > 1e-7/);
});


test("manual checkout fails closed on service lookup errors", () => {
  const route = readFileSync("app/api/orders/manual-upi/route.ts", "utf8");
  const lookup = route.indexOf('const { data: service, error: serviceError }');
  const lookupErrorGuard = route.indexOf('if (serviceError)', lookup);
  const walletApplication = route.indexOf('admin.rpc("submit_manual_payment_order_atomic"');
  assert.ok(lookup >= 0 && lookupErrorGuard > lookup && walletApplication > lookupErrorGuard);
  assert.match(route.slice(lookupErrorGuard, walletApplication), /status: 503/);
});


test("manual checkout uses atomic wallet and order submission", () => {
  const route = readFileSync("app/api/orders/manual-upi/route.ts", "utf8");
  assert.match(route, /admin\.rpc\("submit_manual_payment_order_atomic"/);
  assert.doesNotMatch(route, /supabase\.rpc\("apply_wallet_to_manual_checkout"/);
  assert.doesNotMatch(route, /admin\.from\("orders"\)\.insert/);
  assert.match(route, /requireActiveAccountApi\(supabase, user\.id\)/);
});


test("atomic manual checkout SQL rejects zero-rate or disabled services before debit", () => {
  const sql = readFileSync("docs/release/sql/atomic-manual-checkout-expand-REVIEW-ONLY.sql", "utf8");
  const guard = sql.indexOf("AND is_active IS TRUE AND accepts_new_orders IS TRUE");
  const debit = sql.indexOf("UPDATE public.profiles SET balance=balance-v_applied");
  assert.ok(guard >= 0 && debit > guard);
  assert.match(sql.slice(guard, debit), /AND rate IS NOT NULL AND rate > 0/);
});


test("atomic checkout replay checks the original payment method as well as UTR", () => {
  const sql = readFileSync("docs/release/sql/atomic-manual-checkout-expand-REVIEW-ONLY.sql", "utf8");
  const replay = sql.slice(sql.indexOf("IF v_intent.status = 'completed'"), sql.indexOf("IF v_intent.status <> 'created'"));
  assert.match(replay, /Payment Ref:/);
  assert.match(replay, /UTR:/);
  assert.match(replay, /v_order\.customer_note NOT LIKE \(CASE p_payment_method/);
  assert.match(replay, /WHEN 'bank_transfer' THEN 'Bank transfer \(IMPS\/NEFT\)'/);
  assert.match(replay, /WHEN 'usdt_trc20' THEN 'USDT \(TRC20\)'/);
});


test("manual checkout replay paths validate matching UTR, reference and method", () => {
  const route = readFileSync("app/api/orders/manual-upi/route.ts", "utf8");
  const requestPath = route.slice(route.indexOf("const { data: existingByRequest"), route.indexOf("const { data: existingUtr"));
  const utrPath = route.slice(route.indexOf("const { data: existingUtr"), route.indexOf("const { data: existingWalletPayment"));
  assert.match(requestPath, /existingByRequestError/);
  assert.match(requestPath, /isSameManualPayment\(existingByRequest, paymentReference, utr, paymentMethod\)/);
  assert.match(utrPath, /isSameManualPayment\(existingUtr, paymentReference, utr, paymentMethod\)/);
  assert.match(utrPath, /customer_note: _note/);
});


test("atomic checkout migration restricts RPC execution to service_role", () => {
  const sql = readFileSync("docs/release/sql/atomic-manual-checkout-expand-REVIEW-ONLY.sql", "utf8");
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.submit_manual_payment_order_atomic\([^)]+\) FROM PUBLIC, anon, authenticated;/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.submit_manual_payment_order_atomic\([^)]+\) TO service_role;/);
  assert.match(sql, /IF coalesce\(auth\.jwt\(\)->>'role',''\) <> 'service_role' THEN/);
});

test("legacy payments action delegates to atomic receipt review without fallback", () => {
  const legacy = actions.slice(actions.indexOf("export async function reviewPayment("), actions.indexOf("export async function setTicketStatus("));
  assert.match(legacy, /await reviewManualWalletPayment\(formData\)/);
  assert.doesNotMatch(legacy, /\.rpc\("admin_review_payment"/);
  const page = readFileSync("app/admin/payments/page.tsx", "utf8");
  assert.match(page, /Approval on hold: trusted receipt settlement required/);
  assert.doesNotMatch(page, /value="approve"/);
});
test("admin financial actions fail closed for anonymous, blocked or unavailable accounts", () => {
  const guard = actions.slice(actions.indexOf("async function requireAdmin("), actions.indexOf("function text("));
  assert.match(guard, /authError \|\| !user \|\| user\.is_anonymous !== false/);
  assert.match(guard, /profileError \|\| profile\?\.role !== "admin" \|\| profile\.is_blocked !== false/);
  assert.ok(guard.indexOf("profile.is_blocked !== false") < guard.indexOf("createAdminClient()"));
  const route = readFileSync("app/api/orders/manual-upi/route.ts", "utf8");
  assert.match(route, /authError \|\| !user \|\| user\.is_anonymous !== false/);
});
test("reward review rejects invalid decisions and protects terminal ledger state", () => {
  const reward = actions.slice(actions.indexOf("export async function reviewReward("), actions.indexOf("export async function moderateReview("));
  assert.ok(reward.includes('!["credit", "reject"].includes(decision)'));
  assert.ok(reward.includes('.in("status", ["pending", "approved"]).is("transaction_id", null)'));
  assert.ok(reward.includes('if (error || !data) throw new Error'));
  const page = readFileSync("app/admin/rewards/page.tsx", "utf8");
  assert.equal(page.split('disabled={!["pending","approved"].includes(e.status)}').length - 1, 2);
});

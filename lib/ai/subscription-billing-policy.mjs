// REVIEW FOUNDATION ONLY. No imports, IO, charges, entitlements or route wiring.
// Expected invoice is a trusted, immutable server snapshot, never a client quote.
// Verified evidence must be produced by a future authenticated gateway adapter.
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const money=x=>Number.isSafeInteger(x)&&x>0;
const plans=new Set(['creator','business','agency']);
export function evaluateSubscriptionCapture(invoice,evidence) {
  if (!invoice||!evidence||!key(invoice.id)||!key(invoice.userId)||!key(invoice.providerOrderId)||!plans.has(invoice.planId)||!money(invoice.amountPaise)||invoice.currency!=='INR'||!key(invoice.periodId)||invoice.provider!=='razorpay'&&invoice.provider!=='cashfree') return {decision:'reject',reason:'INVALID_INVOICE'};
  if(evidence.verified!==true||evidence.status!=='captured'||!key(evidence.paymentId)||evidence.provider!==invoice.provider||evidence.providerOrderId!==invoice.providerOrderId||evidence.amountPaise!==invoice.amountPaise||evidence.currency!==invoice.currency) return {decision:'reject',reason:'EVIDENCE_MISMATCH'};
  if(invoice.status==='paid') return invoice.providerPaymentId===evidence.paymentId?{decision:'duplicate'}:{decision:'reject',reason:'PAYMENT_CONFLICT'};
  if(invoice.status!=='pending'||invoice.providerPaymentId!=null) return {decision:'reject',reason:'INVOICE_NOT_PENDING'};
  // This is a proposed atomic transaction input, not an applied credit or charge.
  return {decision:'settle',invoiceId:invoice.id,userId:invoice.userId,planId:invoice.planId,periodId:invoice.periodId,provider:invoice.provider,providerPaymentId:evidence.paymentId,amountPaise:invoice.amountPaise,currency:invoice.currency};
}

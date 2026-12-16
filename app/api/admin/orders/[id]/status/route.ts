import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdminApi } from "@/lib/admin/require-admin-api";
import { recordTrustedEvent } from "@/lib/analytics/server";
import { orderNotificationEvents } from "@/lib/orders/notification-policy";
import { enqueueOrderNotice } from "@/lib/orders/notification-outbox";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyFinancialAdminSession } from "@/lib/security/financial-session";
import { atomicWalletRefund } from "@/lib/admin/atomic-wallet-refund.mjs";
import { isUuid, requireSameOrigin, requireJson } from "@/lib/security/request";

const statuses = new Set([
  "pending", "processing", "in_progress", "partial", "completed", "cancelled",
  "refunded", "failed", "refill_requested", "refilling",
]);

export async function POST(request: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  const auth = await requireAdminApi();
  if ("response" in auth) return auth.response;
  const originError = requireSameOrigin(request); if (originError) return originError;
  const jsonError = requireJson(request); if (jsonError) return jsonError;
  if (!isUuid(params.id)) return NextResponse.json({ error: "Invalid order ID" }, { status: 422 });
  const admin = createAdminClient();
  const financialAuth = await verifyFinancialAdminSession(auth.supabase, admin, auth.user.id);
  if (!financialAuth.ok) return NextResponse.json({ error: "Financial authorization unavailable" }, { status: financialAuth.status });
  const body = (await request.json().catch(() => null)) as { status?: string; note?: string; receiptVerified?: boolean; verifiedTransactionId?: string } | null;
  const status = String(body?.status ?? "").toLowerCase();
  if (!statuses.has(status)) return NextResponse.json({ error: "Unsupported order status" }, { status: 422 });

  const { data: currentOrder, error: currentOrderError } = await auth.supabase
    .from("orders")
    .select("id,user_id,charge,status,payment_status,admin_note,customer_note")
    .eq("id", params.id)
    .maybeSingle();
  if (currentOrderError) return NextResponse.json({ error: currentOrderError.message }, { status: 400 });
  if (!currentOrder) return NextResponse.json({ error: "Order not found" }, { status: 404 });

  const awaitingPaymentVerification = currentOrder.payment_status === "verification_pending";
  if (awaitingPaymentVerification && !["processing", "cancelled", "failed"].includes(status)) {
    return NextResponse.json({ error: "Verify the payment before moving this order beyond Pending." }, { status: 409 });
  }

  if (awaitingPaymentVerification && status === "processing") {
    const submittedId = String(currentOrder.customer_note || "").match(/UTR:\s*([A-Za-z0-9-]{8,80})\./i)?.[1];
    if (body?.receiptVerified !== true || !submittedId || !Number.isFinite(Number(currentOrder.charge)) || Number(currentOrder.charge) <= 0) {
      return NextResponse.json({ error: "Confirm the actual incoming payment and ensure a valid submitted transaction ID and amount exist." }, { status: 422 });
    }
  }

  // Explicit refund command only; atomic RPC owns balance, ledger and status.
  if (status === "refunded" && currentOrder.payment_status === "paid" &&
      ["pending", "refunded"].includes(currentOrder.status)) {
    const result = await atomicWalletRefund({ adminClient: admin, authorization: financialAuth, orderId: params.id });
    if (!result.ok) return NextResponse.json({ error: "Refund reconciliation required. Refresh order and contact support; do not manually credit the wallet." }, { status: result.status });
    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${params.id}`);
    revalidatePath("/dashboard/orders");
    revalidatePath("/dashboard/wallet");
    return NextResponse.json({ data: { id: params.id, status: "refunded" }, refund: result.refund });
  }
  if (currentOrder.status === "refunded") return NextResponse.json({ error: "Refunded orders cannot be reopened." }, { status: 409 });
  if (["cancelled", "refunded"].includes(status) &&
      (currentOrder.payment_status !== "failed" || status === "refunded")) {
    return NextResponse.json({ error: "Refund reconciliation required. No order or wallet change was made." }, { status: 409 });
  }
  const update: Record<string, string | null> = { status };
  if (awaitingPaymentVerification && status === "processing") {
    update.payment_status = "paid";
    const submittedId = String(currentOrder.customer_note || "").match(/UTR:\s*([A-Za-z0-9-]{8,80})\./i)?.[1];
    const verifiedNote = `Manual receipt confirmed by admin ${auth.user.id} at ${new Date().toISOString()}. Customer-submitted transaction ID: ${submittedId}. Amount: INR ${Number(currentOrder.charge).toFixed(2)}. Admin attested to independent verification of incoming funds, destination and transaction ID.`;
    update.admin_note = `${verifiedNote}${currentOrder.admin_note ? ` Previous note: ${currentOrder.admin_note}` : ""}`.slice(0, 2000);
  } else if (awaitingPaymentVerification && status === "failed") {
    update.payment_status = "failed";
    const failedNote = `Manual payment verification failed by admin on ${new Date().toISOString()}.`;
    update.admin_note = body?.note !== undefined
      ? `${failedNote} ${String(body.note).trim().slice(0, 1800)}`.trim()
      : `${failedNote}${currentOrder.admin_note ? ` ${currentOrder.admin_note}` : ""}`.slice(0, 2000);
  } else if (body?.note !== undefined) {
    update.admin_note = String(body.note).trim().slice(0, 2000) || null;
  }

  const { data, error } = await auth.supabase.from("orders").update(update).eq("id", params.id).eq("payment_status", currentOrder.payment_status).eq("status", currentOrder.status).select("*").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!data) return NextResponse.json({ error: "Order changed during review. Refresh and try again." }, { status: 409 });

  const paymentVerified = awaitingPaymentVerification && status === "processing";
  if (paymentVerified) {
    try {
      await recordTrustedEvent({
        eventName: "payment_completed",
        customerId: currentOrder.user_id,
        pagePath: `/admin/orders/${params.id}`,
        eventId: `manual-upi-payment-completed:${params.id}`,
        metadata: {
          method: "manual_upi",
          currency: "INR",
          value: Number(currentOrder.charge),
          order_id: params.id,
          payment_status: "paid",
          source: "admin_verification",
        },
      });
    } catch (analyticsError) {
      console.error("[MANUAL_UPI_PAYMENT_COMPLETED_ANALYTICS_ERROR]", analyticsError);
    }
  }

  const paymentFailed = awaitingPaymentVerification && status === "failed";
  if (paymentFailed) {
    try {
      await recordTrustedEvent({
        eventName: "payment_failed",
        customerId: currentOrder.user_id,
        pagePath: `/admin/orders/${params.id}`,
        eventId: `manual-upi-payment-failed:${params.id}`,
        metadata: {
          method: "manual_upi",
          currency: "INR",
          value: Number(currentOrder.charge),
          order_id: params.id,
          payment_status: "failed",
          source: "admin_verification",
        },
      });
    } catch (analyticsError) {
      console.error("[MANUAL_UPI_PAYMENT_FAILED_ANALYTICS_ERROR]", analyticsError);
    }
  }

  const refund = null; // No implicit refund; atomic settlement is a separate release gate.

  // Best-effort enqueue after the order update and refund handling. Email delivery remains gated.
  if (process.env.ORDER_NOTIFICATIONS_ENABLED === "true") {
    try {
      const events = orderNotificationEvents(
        { status: currentOrder.status, paymentStatus: currentOrder.payment_status },
        { status: data.status, paymentStatus: data.payment_status },
      );
      if (events.length) {
        const { data: customer, error: customerError } = await createAdminClient().auth.admin.getUserById(currentOrder.user_id);
        if (customerError) throw customerError;
        for (const kind of events) {
          await enqueueOrderNotice(params.id, kind, customer.user?.email ?? null);
        }
      }
    } catch (notificationError) {
      console.error("[order-notifications] enqueue failed", notificationError);
    }
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${params.id}`);
  revalidatePath("/admin/analytics");
  revalidatePath("/dashboard/orders");
  revalidatePath("/dashboard/wallet");
  return NextResponse.json({ data, refund, paymentVerified, paymentFailed });
}

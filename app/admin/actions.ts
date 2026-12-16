"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { verifyFinancialAdminSession } from "@/lib/security/financial-session";

async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user || user.is_anonymous !== false) redirect("/login");
  const { data: profile, error: profileError } = await supabase.from("profiles").select("role,is_blocked").eq("id", user.id).single();
  if (profileError || profile?.role !== "admin" || profile.is_blocked !== false) redirect("/dashboard");
  return { supabase, user, adminSupabase: createAdminClient() };
}

function text(formData: FormData, name: string) { return String(formData.get(name) || "").trim(); }
function number(formData: FormData, name: string) { return Number(formData.get(name)); }

export async function updateRewardRules(formData: FormData) { const { supabase, user, adminSupabase } = await requireAdmin();
  if ((await verifyFinancialAdminSession(supabase, adminSupabase, user.id)).ok !== true) throw new Error("Financial authorization unavailable. Sign in again or contact support.");
  const {error}=await supabase.from("reward_programme_rules").update({enabled:text(formData,"enabled")==="true",manual_approval:text(formData,"manual_approval")==="true",minimum_order_amount:number(formData,"minimum_order_amount"),referrer_reward:number(formData,"referrer_reward"),new_customer_reward:number(formData,"new_customer_reward"),referral_expiry_days:number(formData,"referral_expiry_days"),loyalty_spend_threshold:number(formData,"loyalty_spend_threshold")||null,loyalty_reward:number(formData,"loyalty_reward")||null,updated_by:user.id,updated_at:new Date().toISOString()}).eq("id",true);if(error)throw new Error(error.message);revalidatePath("/admin/rewards");revalidatePath("/dashboard/rewards") }
export async function reviewReward(formData: FormData) {
  const { supabase, adminSupabase, user } = await requireAdmin();
  if ((await verifyFinancialAdminSession(supabase, adminSupabase, user.id)).ok !== true) throw new Error("Financial authorization unavailable. Sign in again or contact support.");
  
  const id = text(formData, "id"), decision = text(formData, "decision");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
      !["credit", "reject"].includes(decision)) throw new Error("Invalid reward review request.");
  if (decision === "credit") {
    const { error } = await adminSupabase.rpc("admin_credit_reward", { p_event: id });
    if (error) throw new Error("Unable to credit reward.");
  } else {
    const { data, error } = await supabase.from("customer_reward_events")
      .update({ status: "rejected", internal_note: text(formData, "note"), updated_at: new Date().toISOString() })
      .eq("id", id).in("status", ["pending", "approved"]).is("transaction_id", null)
      .select("id").maybeSingle();
    if (error || !data) throw new Error("Reward is no longer eligible for rejection.");
  }
  revalidatePath("/admin/rewards");
  revalidatePath("/dashboard/rewards");
}

export async function moderateReview(formData: FormData) {
  const { supabase, user } = await requireAdmin(); const id=text(formData,"id"); const status=text(formData,"status");
  if(!["pending","approved","rejected"].includes(status)) throw new Error("Invalid review status.");
  const {error}=await supabase.from("customer_reviews").update({moderation_status:status,featured:text(formData,"featured")==="true",published_at:status==="approved"?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq("id",id); if(error)throw new Error(error.message);
  await supabase.from("review_moderation_notes").upsert({review_id:id,note:text(formData,"note"),updated_by:user.id,updated_at:new Date().toISOString()}); revalidatePath("/admin/reviews"); revalidatePath("/reviews");
}

export async function saveCaseStudy(formData: FormData) {
  const {supabase}=await requireAdmin(); const id=text(formData,"id"); const published=text(formData,"published")==="true"; const permission=text(formData,"permission_confirmed")==="true"; if(published&&!permission)throw new Error("Publishing requires confirmed customer permission.");
  const payload={slug:text(formData,"slug").toLowerCase().replace(/[^a-z0-9-]+/g,"-").replace(/^-|-$/g,""),title:text(formData,"title"),platform:text(formData,"platform"),service_name:text(formData,"service_name"),customer_type:text(formData,"customer_type"),challenge:text(formData,"challenge"),service_selected:text(formData,"service_selected"),ordered_quantity:number(formData,"ordered_quantity")||null,delivery_timeline:text(formData,"delivery_timeline")||null,outcome:text(formData,"outcome"),customer_quote:text(formData,"customer_quote")||null,permission_confirmed:permission,published,featured:text(formData,"featured")==="true",seo_title:text(formData,"seo_title")||null,seo_description:text(formData,"seo_description")||null,related_service_href:text(formData,"related_service_href")||null,related_packages_href:text(formData,"related_packages_href")||null,published_at:published?new Date().toISOString():null,updated_at:new Date().toISOString()}; const result=id?await supabase.from("case_studies").update(payload).eq("id",id):await supabase.from("case_studies").insert(payload);if(result.error)throw new Error(result.error.message);revalidatePath("/admin/case-studies");revalidatePath("/case-studies");
}

export async function addService(formData: FormData) {
  const { supabase } = await requireAdmin();
  const isActive = text(formData, "is_active") !== "false";
  await supabase.from("services").insert({
    category_id: number(formData, "category_id"),
    name: text(formData, "name"),
    rate: number(formData, "rate"),
    min: number(formData, "min"),
    max: number(formData, "max") || 1000000,
    delivery_time: text(formData, "delivery_time") || "1-7 days",
    refill_policy: text(formData, "refill_policy") || "Refill eligible",
    quality_type: text(formData, "quality_type") || "Premium",
    important_instruction: text(formData, "important_instruction") || "Use a public URL only.",
    platform: text(formData, "platform") || null,
    description: text(formData, "description"),
    is_active: isActive,
    status: isActive ? "active" : "inactive",
  });
  revalidatePath("/admin/services");
}

export async function updateService(formData: FormData) {
  const { supabase } = await requireAdmin();
  const isActive = text(formData, "is_active") !== "false";
  await supabase.from("services").update({
    category_id: number(formData, "category_id"),
    name: text(formData, "name"),
    rate: number(formData, "rate"),
    min: number(formData, "min"),
    max: number(formData, "max") || 1000000,
    delivery_time: text(formData, "delivery_time") || "1-7 days",
    refill_policy: text(formData, "refill_policy") || "Refill eligible",
    quality_type: text(formData, "quality_type") || "Premium",
    important_instruction: text(formData, "important_instruction") || "Use a public URL only.",
    platform: text(formData, "platform") || null,
    description: text(formData, "description"),
    is_active: isActive,
    status: isActive ? "active" : "inactive",
  }).eq("id", number(formData, "id"));
  revalidatePath("/admin/services");
}

export async function updateServiceHealth(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const id = number(formData, "id");
  const healthStatus = text(formData, "health_status");
  const allowed = new Set(["stable", "high_demand", "slower_delivery", "limited", "paused", "maintenance"]);
  if (!Number.isInteger(id) || !allowed.has(healthStatus)) throw new Error("Invalid service health update.");

  const { data: current, error: readError } = await supabase.from("services").select("health_status").eq("id", id).single();
  if (readError || !current) throw new Error("Service health could not be loaded.");
  const acceptsNewOrders = text(formData, "accepts_new_orders") === "true" && healthStatus !== "paused";
  const lastTested = text(formData, "last_tested_at");
  const internalNote = text(formData, "admin_health_note") || null;
  const { error } = await supabase.from("services").update({
    health_status: healthStatus,
    health_message: text(formData, "health_message") || null,
    accepts_new_orders: acceptsNewOrders,
    last_tested_at: lastTested ? new Date(lastTested).toISOString() : null,
    health_updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (error) throw new Error(`Health update failed: ${error.message}`);
  const { error: historyError } = await supabase.from("service_health_history").insert({
    service_id: id,
    previous_status: current.health_status,
    new_status: healthStatus,
    changed_by: user.id,
    internal_reason: internalNote,
  });
  if (historyError) throw new Error(`Health saved, but audit history failed: ${historyError.message}`);
  revalidatePath("/admin/services");
  revalidatePath("/dashboard/new-order");
  revalidatePath("/services");
  revalidatePath("/packages");
}

export async function deleteService(formData: FormData) {
  const { supabase } = await requireAdmin();
  await supabase.from("services").delete().eq("id", number(formData, "id"));
  revalidatePath("/admin/services");
}

export async function addCategory(formData: FormData) {
  const { supabase } = await requireAdmin();
  await supabase.from("categories").insert({ name: text(formData, "name") });
  revalidatePath("/admin/categories"); revalidatePath("/admin/services");
}

export async function updateCategory(formData: FormData) {
  const { supabase } = await requireAdmin();
  await supabase.from("categories").update({ name: text(formData, "name") }).eq("id", number(formData, "id"));
  revalidatePath("/admin/categories"); revalidatePath("/admin/services");
}

export async function deleteCategory(formData: FormData) {
  const { supabase } = await requireAdmin();
  await supabase.from("categories").delete().eq("id", number(formData, "id"));
  revalidatePath("/admin/categories");
}

export async function updateOrder(formData: FormData) {
  const { supabase, adminSupabase, user } = await requireAdmin();
  if ((await verifyFinancialAdminSession(supabase, adminSupabase, user.id)).ok !== true) throw new Error("Financial authorization unavailable. Sign in again or contact support.");
  

  const orderId = text(formData, "id");
  const nextStatus = text(formData, "status");
  const providerOrderId = text(formData, "provider_order_id") || null;
  const adminNotes = text(formData, "admin_notes") || null;
  const startCount = Number(formData.get("start_count") || 0);
  const remains = Number(formData.get("remains") || 0);

  const { data: currentOrder } = await supabase
    .from("orders")
    .select("id, user_id, charge, status, payment_status")
    .eq("id", orderId)
    .single();

  if (!currentOrder) {
    revalidatePath("/admin/orders");
    return;
  }

  // The legacy admin form must not bypass manual receipt verification.
  if (currentOrder.payment_status === "verification_pending" &&
      !["pending", "cancelled", "failed"].includes(nextStatus)) {
    throw new Error("Verify the incoming payment through the dedicated approval workflow before fulfillment.");
  }

  // Legacy balance + ledger writes were not atomic. Paid/unknown cancellations
  // require the separately reviewed refund workflow before changing order state.
  if (currentOrder.status === "refunded" && nextStatus !== "refunded") throw new Error("Refunded orders cannot be reopened.");
  if (["cancelled", "refunded"].includes(nextStatus) &&
      (currentOrder.payment_status !== "failed" || nextStatus === "refunded")) {
    throw new Error("Refund reconciliation required. No order or wallet change was made.");
  }
  const { data: savedOrder, error: saveError } = await supabase
    .from("orders")
    .update({
      status: nextStatus,
      provider_order_id: providerOrderId,
      admin_notes: adminNotes,
      start_count: Number.isFinite(startCount) ? Math.max(0, startCount) : 0,
      remains: Number.isFinite(remains) ? Math.max(0, remains) : 0,
    })
    .eq("id", orderId)
    .eq("status", currentOrder.status)
    .eq("payment_status", currentOrder.payment_status)
    .select("id").maybeSingle();
  if (saveError || !savedOrder) throw new Error("Order changed or could not be updated.");

  revalidatePath("/admin/orders"); revalidatePath("/admin");
}

export async function adjustBalance(formData: FormData) {
  const { adminSupabase, supabase, user } = await requireAdmin();
  if ((await verifyFinancialAdminSession(supabase, adminSupabase, user.id)).ok !== true) throw new Error("Financial authorization unavailable. Sign in again or contact support.");
  
  const targetId = text(formData, "user_id"), amount = number(formData, "amount"), operation = text(formData, "operation");
  if (targetId === user.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId) ||
      !Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100)) ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7 || !["add", "deduct"].includes(operation)) {
    throw new Error("Invalid balance adjustment.");
  }
  const { error } = await adminSupabase.rpc("admin_adjust_balance", { p_user_id: targetId, p_amount: amount, p_operation: operation });
  if (error) throw new Error("Balance adjustment failed.");
  revalidatePath("/admin/users"); revalidatePath("/admin/transactions"); revalidatePath("/admin");
}

export async function changeUserRole(formData: FormData) {
  const { supabase, user, adminSupabase } = await requireAdmin();
  if ((await verifyFinancialAdminSession(supabase, adminSupabase, user.id)).ok !== true) throw new Error("Financial authorization unavailable. Sign in again or contact support.");
  
  const userId = text(formData, "user_id");
  if (userId === user.id && text(formData, "role") !== "admin") return;
  await supabase.from("profiles").update({ role: text(formData, "role") }).eq("id", userId);
  revalidatePath("/admin/users");
}

export async function setUserBlocked(formData: FormData) {
  const { adminSupabase, supabase, user } = await requireAdmin();
  if ((await verifyFinancialAdminSession(supabase, adminSupabase, user.id)).ok !== true) throw new Error("Financial authorization unavailable. Sign in again or contact support.");
  
  await adminSupabase.rpc("admin_set_user_blocked", {
    p_user_id: text(formData, "user_id"),
    p_blocked: text(formData, "blocked") === "true",
  });
  revalidatePath("/admin/users");
}

export async function addPackage(formData: FormData) {
  const { supabase } = await requireAdmin();
  await supabase.from("packages").insert({
    name: text(formData, "name"),
    platform: text(formData, "platform"),
    price: number(formData, "price"),
    features: text(formData, "features").split("\n").map((item) => item.trim()).filter(Boolean),
    is_active: text(formData, "is_active") !== "false",
  });
  revalidatePath("/admin/packages");
}

export async function updatePackage(formData: FormData) {
  const { supabase } = await requireAdmin();
  await supabase.from("packages").update({
    name: text(formData, "name"),
    platform: text(formData, "platform"),
    price: number(formData, "price"),
    features: text(formData, "features").split("\n").map((item) => item.trim()).filter(Boolean),
    is_active: text(formData, "is_active") !== "false",
    updated_at: new Date().toISOString(),
  }).eq("id", number(formData, "id"));
  revalidatePath("/admin/packages");
}

export async function deletePackage(formData: FormData) {
  const { supabase } = await requireAdmin();
  await supabase.from("packages").delete().eq("id", number(formData, "id"));
  revalidatePath("/admin/packages");
}

export async function reviewPayment(formData: FormData) {
  // Do not allow the legacy payment screen to bypass atomic receipt review.
  await reviewManualWalletPayment(formData);
  revalidatePath("/admin/payments");
  revalidatePath("/admin/users");
  revalidatePath("/admin");
}

export async function setTicketStatus(formData: FormData) {
  const { supabase } = await requireAdmin();
  const status = text(formData, "status");
  if (!["open","waiting_for_support","waiting_for_customer","resolved","closed"].includes(status)) throw new Error("Invalid ticket status.");
  await supabase.from("support_tickets").update({ status, updated_at: new Date().toISOString(), resolved_at: status === "resolved" ? new Date().toISOString() : null }).eq("id", text(formData, "ticket_id"));
  revalidatePath("/admin/support");
}

export async function updateWebsiteSettings(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const rates = {
    INR: 1,
    USD: number(formData, "rate_USD"),
    EUR: number(formData, "rate_EUR"),
    GBP: number(formData, "rate_GBP"),
    AED: number(formData, "rate_AED"),
    CAD: number(formData, "rate_CAD"),
    AUD: number(formData, "rate_AUD"),
  };
  await supabase.from("website_settings").upsert({
    key: "general",
    value: {
      whatsapp_number: text(formData, "whatsapp_number"),
      support_email: text(formData, "support_email"),
      currency_rates: rates,
      payment_instructions: text(formData, "payment_instructions"),
      notice_text: text(formData, "notice_text"),
    },
    updated_at: new Date().toISOString(),
    updated_by: user.id,
  });
  revalidatePath("/admin/settings");
}


export async function reviewManualWalletPayment(formData: FormData) {
  const { adminSupabase, user, supabase } = await requireAdmin();
  if ((await verifyFinancialAdminSession(supabase, adminSupabase, user.id)).ok !== true) throw new Error("Financial authorization unavailable. Sign in again or contact support.");
  
  const id = text(formData, "id");
  const decision = text(formData, "decision");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
      !["approve", "reject"].includes(decision)) throw new Error("Invalid payment review request.");
  if (decision === "approve" && text(formData, "receiptVerified") !== "yes") {
    throw new Error("Independently verify receipt, destination, amount and transaction ID before approval.");
  }
  const { data: transaction, error: readError } = await adminSupabase
    .from("transactions")
    .select("id,amount,type,status,payment_method,provider_payment_id")
    .eq("id", id).single();
  if (readError || !transaction || transaction.status !== "pending" || transaction.type !== "credit" ||
      !["manual_upi", "manual_bank_transfer", "manual_usdt_trc20"].includes(String(transaction.payment_method))) {
    throw new Error("Pending manual deposit not found. Refresh before reviewing.");
  }
  const submittedId = String(transaction.provider_payment_id || "").trim();
  if (decision === "approve" && (!/^[A-Za-z0-9-]{8,80}$/.test(submittedId) || !Number.isFinite(Number(transaction.amount)) || Number(transaction.amount) <= 0)) {
    throw new Error("Missing or invalid submitted payment reference or amount.");
  }
  const evidence = decision === "approve"
    ? `Admin ${user.id} confirmed independent receipt of INR ${Number(transaction.amount).toFixed(2)} for ${transaction.payment_method}, submitted transaction ${submittedId}, at ${new Date().toISOString()}.`
    : `Admin ${user.id} rejected manual deposit at ${new Date().toISOString()}.`;
  // Database RPC locks the pending deposit, checks the reference and credits only once.
  const { error } = await adminSupabase.rpc("admin_review_manual_wallet_payment", {
    p_transaction_id: id,
    p_decision: decision,
    p_verified_transaction_id: decision === "approve" ? submittedId : "",
    p_evidence: evidence,
  });
  if (error) throw new Error("Unable to review deposit: " + error.message);
  revalidatePath("/admin/transactions");
  revalidatePath("/dashboard/wallet");
}

export async function updateTransactionStatus(formData: FormData) {
  const { supabase, user, adminSupabase } = await requireAdmin();
  if ((await verifyFinancialAdminSession(supabase, adminSupabase, user.id)).ok !== true) throw new Error("Financial authorization unavailable. Sign in again or contact support.");
  
  const id = text(formData, "id");
  const status = text(formData, "status");
  if (!["pending", "completed", "failed", "cancelled"].includes(status)) throw new Error("Invalid transaction status.");
  const { data: transaction, error: readError } = await supabase
    .from("transactions")
    .select("id,status,payment_method")
    .eq("id", id).single();
  if (readError || !transaction) throw new Error("Transaction could not be loaded.");
  if (["manual_upi", "manual_bank_transfer", "manual_usdt_trc20"].includes(String(transaction.payment_method))) {
    throw new Error("Manual payment deposits require verified receipt and a dedicated approval workflow. Status changes are blocked here.");
  }
  if (transaction.status !== status) {
    const { error } = await supabase.from("transactions").update({ status }).eq("id", id).eq("status", transaction.status);
    if (error) throw new Error("Transaction update failed.");
  }
  revalidatePath("/admin/transactions");
}

export async function replyToTicket(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const ticketId = text(formData, "ticket_id");
  const message = text(formData, "message");
  if (!ticketId || !message) return;
  const { error } = await supabase.from("support_messages").insert({
    ticket_id: ticketId,
    sender_id: user.id,
    message,
  });
  if (error) throw new Error(`Unable to send support reply: ${error.message}`);
  const { error: statusError } = await supabase.from("support_tickets").update({ status: "waiting_for_customer", updated_at: new Date().toISOString(), last_reply_at: new Date().toISOString() }).eq("id", ticketId);
  if (statusError) throw new Error(`Reply sent, but ticket status could not be updated: ${statusError.message}`);
  revalidatePath("/admin/support");
  revalidatePath("/dashboard/support");
  redirect(`/admin/support?ticket=${encodeURIComponent(ticketId)}`);
}

export async function closeTicket(formData: FormData) {
  const { supabase } = await requireAdmin();
  await supabase.from("support_tickets").update({ status: "closed" }).eq("id", text(formData, "ticket_id"));
  revalidatePath("/admin/support");
}

export async function addSupportInternalNote(formData: FormData) {
  const { supabase, user } = await requireAdmin();
  const note = text(formData, "note");
  if (!note) return;
  const { error } = await supabase.from("support_internal_notes").insert({ ticket_id: text(formData, "ticket_id"), admin_id: user.id, note });
  if (error) throw new Error(`Internal note could not be saved: ${error.message}`);
  revalidatePath("/admin/support");
}

export async function acknowledgeIncident(formData: FormData) {
  const { supabase, user } = await requireAdmin(); const id = text(formData, "id");
  await supabase.from("operational_incidents").update({ status: "acknowledged", acknowledged_at: new Date().toISOString(), acknowledged_by: user.id, updated_at: new Date().toISOString() }).eq("id", id).eq("status", "open");
  revalidatePath("/admin/incidents"); revalidatePath("/admin");
}
export async function resolveIncident(formData: FormData) {
  const { supabase, user } = await requireAdmin(); const id = text(formData, "id"); const note = text(formData, "note");
  if (note.length < 3 || note.length > 1000) throw new Error("A resolution note between 3 and 1000 characters is required.");
  await supabase.from("operational_incidents").update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: user.id, resolution_note: note, updated_at: new Date().toISOString() }).eq("id", id).in("status", ["open", "acknowledged"]);
  revalidatePath("/admin/incidents"); revalidatePath("/admin");
}

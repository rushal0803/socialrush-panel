import type { SupabaseClient } from "@supabase/supabase-js";

type RefundableOrder = {
  id: string;
  user_id: string;
  charge: number | string | null;
  status?: string | null;
};

// Legacy compatibility only: never issue split balance/ledger writes.
// Any residual caller must fail closed until the atomic settlement capability,
// trusted debit evidence and authorized actor are verified in one transaction.
export async function refundOrderToWalletOnce(
  _supabase: SupabaseClient,
  _order: RefundableOrder,
  _reason = "Refund for cancelled order",
): Promise<{ refunded: boolean; amount: number; alreadyRefunded?: boolean; reason?: string }> {
  throw new Error("Refund reconciliation required. Legacy refund writes are disabled.");
}

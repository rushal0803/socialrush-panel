type Props = {
  orderId: string;
  paymentStatus: string | null;
  customerNote: string | null;
  amount: number;
};

export default function AdminPendingPaymentVerification({ paymentStatus, customerNote, amount }: Props) {
  if (paymentStatus !== "verification_pending") return null;
  return (
    <section className="rounded-3xl border border-amber-300 bg-amber-50 p-5 shadow-sm sm:p-6">
      <p className="text-[10px] font-black uppercase tracking-[.16em] text-amber-700">Manual payment verification · On hold</p>
      <h2 className="mt-2 text-lg font-black text-slate-950">Order total: ₹{Number(amount).toLocaleString("en-IN")}</h2>
      <p className="mt-2 text-sm leading-6 text-slate-700">Payment approval is on hold until trusted receipt settlement is available. For split-wallet orders the external amount must be reconciled separately; the order total is not proof of the outstanding bank payment.</p>
      <div className="mt-4 rounded-2xl border border-amber-200 bg-white p-4 text-sm text-slate-800">
        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Customer payment submission (unverified)</p>
        <p className="mt-2 break-words font-semibold">{customerNote || "Payment details were not saved."}</p>
      </div>
      <button type="button" disabled className="mt-4 min-h-12 w-full rounded-xl bg-slate-500 px-5 py-3 text-sm font-black text-white opacity-60">Approval unavailable</button>
    </section>
  );
}

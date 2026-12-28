// Pure settlement boundary: no network, credentials, or provider calls.
export function checkCapturedWalletPayment(payment,tx) {
  if (!payment || !tx || tx.type!=='credit' || tx.payment_method!=='razorpay') return false;
  if (typeof payment.id!=='string'||!payment.id.trim()||typeof payment.order_id!=='string'||!payment.order_id.trim()||payment.order_id!==tx.provider_order_id||payment.currency!=='INR'||payment.status!=='captured') return false;
  const raw=tx.amount;
  if ((typeof raw!=='number'&&typeof raw!=='string')||!/^\d+(?:\.\d{1,2})?$/.test(String(raw))) return false;
  const [whole,fraction='']=String(raw).split('.');
  const paise=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(!Number.isSafeInteger(paise)||paise<=0||payment.amount!==paise) return false;
  return tx.status==='pending'||(tx.status==='completed'&&tx.provider_payment_id===payment.id);
}

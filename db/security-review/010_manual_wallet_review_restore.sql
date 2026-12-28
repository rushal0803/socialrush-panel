-- REVIEW ONLY. Never run against hosted databases.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF;
 IF to_regprocedure('public.admin_review_manual_wallet_payment(uuid,text,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'MANUAL_REVIEW_ALREADY_EXISTS'; END IF;
END $guard$;
-- Candidate based on repository migration 202610110001; not a production migration.
CREATE FUNCTION public.admin_review_manual_wallet_payment(p_transaction_id uuid,p_decision text,p_verified_transaction_id text,p_evidence text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE v public.transactions%rowtype;
BEGIN
 IF coalesce(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 IF p_decision IS NULL OR p_decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'Invalid decision'; END IF;
 IF length(trim(coalesce(p_evidence,'')))<(CASE WHEN p_decision='approve' THEN 20 ELSE 12 END) OR length(p_evidence)>1000 THEN RAISE EXCEPTION 'Review evidence required'; END IF;
 SELECT * INTO v FROM public.transactions WHERE id=p_transaction_id FOR UPDATE;
 IF NOT FOUND OR v.status IS DISTINCT FROM 'pending' OR v.type IS DISTINCT FROM 'credit' OR v.payment_method IS NULL OR v.payment_method NOT IN ('manual_upi','manual_bank_transfer','manual_usdt_trc20') THEN RAISE EXCEPTION 'Pending manual deposit not found'; END IF;
 IF p_decision='approve' THEN
  IF v.amount IS NULL OR v.amount::text IN ('NaN','Infinity','-Infinity') OR v.amount<=0 OR v.amount<>round(v.amount,2) THEN RAISE EXCEPTION 'Invalid deposit amount'; END IF;
  IF trim(coalesce(p_verified_transaction_id,'')) !~ '^[A-Za-z0-9-]{8,80}$' OR upper(trim(p_verified_transaction_id)) IS DISTINCT FROM upper(v.provider_payment_id) THEN RAISE EXCEPTION 'Transaction ID does not match'; END IF;
  UPDATE public.profiles SET balance=balance+v.amount WHERE id=v.user_id AND balance>=0 AND balance::text NOT IN ('NaN','Infinity','-Infinity');
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet profile missing or invalid'; END IF;
 END IF;
 UPDATE public.transactions SET status=CASE WHEN p_decision='approve' THEN 'completed' ELSE 'failed' END,
 metadata=coalesce(v.metadata,'{}'::jsonb)||jsonb_build_object('admin_review_decision',p_decision,'admin_review_evidence',trim(p_evidence),'admin_reviewed_at',now(),'admin_verified_transaction_id',CASE WHEN p_decision='approve' THEN trim(p_verified_transaction_id) ELSE NULL END)
 WHERE id=p_transaction_id;
END $fn$;
REVOKE ALL ON FUNCTION public.admin_review_manual_wallet_payment(uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_review_manual_wallet_payment(uuid,text,text,text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.admin_review_payment(uuid,text) FROM service_role;
COMMIT;

-- REVIEW ONLY: intentionally limited to the disposable security fixture.
BEGIN;
DO $guard$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $guard$;
-- Dedicated narrow service-only capability. No session or token contents returned.
-- Strict positive app maximum age and inactivity thresholds are explicit server policy.
CREATE FUNCTION public.ai_verify_active_session_review(p_user_id uuid,p_session_id uuid,p_max_age_seconds integer,p_idle_seconds integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT COALESCE(p_user_id IS NOT NULL AND p_session_id IS NOT NULL
   AND p_max_age_seconds BETWEEN 1 AND 31536000
   AND p_idle_seconds BETWEEN 1 AND p_max_age_seconds
   AND EXISTS (
     SELECT 1 FROM auth.sessions s
     WHERE s.id=p_session_id AND s.user_id=p_user_id
       AND s.created_at IS NOT NULL AND s.created_at<=statement_timestamp()
       AND s.created_at>statement_timestamp()-make_interval(secs=>p_max_age_seconds)
       AND (s.not_after IS NULL OR s.not_after>statement_timestamp())
       AND COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at)<=statement_timestamp()
       AND COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at)>statement_timestamp()-make_interval(secs=>p_idle_seconds)
       AND EXISTS (SELECT 1 FROM auth.refresh_tokens rt WHERE rt.session_id=s.id AND rt.user_id=s.user_id::text AND rt.revoked IS FALSE)
   ),false)
$fn$;
REVOKE ALL ON FUNCTION public.ai_verify_active_session_review(uuid,uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ai_verify_active_session_review(uuid,uuid,integer,integer) TO service_role;
COMMIT;

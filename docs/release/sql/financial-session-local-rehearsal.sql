-- LOCAL REHEARSAL ONLY. Not an automatic or hosted migration.
-- Execute on the network-isolated restored clone as supabase_admin.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() <> 'socialrush_release_rehearsal' OR inet_server_addr() IS NOT NULL
 THEN RAISE EXCEPTION 'ISOLATED_LOCAL_CLONE_REQUIRED'; END IF;
 IF to_regprocedure('public.ai_verify_active_session_review(uuid,uuid,integer,integer)') IS NOT NULL
 THEN RAISE EXCEPTION 'SESSION_CAPABILITY_ALREADY_EXISTS'; END IF;
 IF EXISTS(SELECT 1 FROM auth.sessions) OR EXISTS(SELECT 1 FROM auth.refresh_tokens)
 THEN RAISE EXCEPTION 'EXPECTED_EMPTY_SYNTHETIC_AUTH_BASELINE'; END IF;
END $guard$;

-- Separate candidate; the original fixture-only review SQL and guard are unchanged.
CREATE FUNCTION public.ai_verify_active_session_review(p_user_id uuid,p_session_id uuid,p_max_age_seconds integer,p_idle_seconds integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT COALESCE(p_user_id IS NOT NULL AND p_session_id IS NOT NULL
   AND p_max_age_seconds BETWEEN 1 AND 31536000
   AND p_idle_seconds BETWEEN 1 AND p_max_age_seconds
   AND EXISTS (
     SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
     WHERE s.id=p_session_id AND s.user_id=p_user_id
       AND u.is_anonymous IS FALSE AND u.deleted_at IS NULL
       AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp())
       AND s.created_at IS NOT NULL AND s.created_at<=statement_timestamp()
       AND s.created_at>statement_timestamp()-make_interval(secs=>p_max_age_seconds)
       AND (s.not_after IS NULL OR s.not_after>statement_timestamp())
       AND COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at)<=statement_timestamp()
       AND COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at)>statement_timestamp()-make_interval(secs=>p_idle_seconds)
       AND EXISTS(SELECT 1 FROM auth.refresh_tokens rt WHERE rt.session_id=s.id AND rt.user_id=s.user_id::text AND rt.revoked IS FALSE)
   ),false)
$fn$;
ALTER FUNCTION public.ai_verify_active_session_review(uuid,uuid,integer,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.ai_verify_active_session_review(uuid,uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ai_verify_active_session_review(uuid,uuid,integer,integer) TO service_role;

DO $acl$
BEGIN
 IF has_function_privilege('anon','public.ai_verify_active_session_review(uuid,uuid,integer,integer)','EXECUTE')
 OR has_function_privilege('authenticated','public.ai_verify_active_session_review(uuid,uuid,integer,integer)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.ai_verify_active_session_review(uuid,uuid,integer,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'SESSION_ACL_INVALID'; END IF;
 RAISE NOTICE 'PASS: service-only session capability';
END $acl$;

-- Generated IDs and fake tokens confined to a single rolled-back transaction.
DO $test$
DECLARE
 u uuid:=gen_random_uuid();
 s uuid:=gen_random_uuid();
 other_id uuid:=gen_random_uuid();
BEGIN
 INSERT INTO auth.users(id,aud,role,email,is_anonymous,created_at,updated_at)
 VALUES(u,'authenticated','authenticated',u::text||'@example.invalid',false,now(),now());
 INSERT INTO auth.sessions(id,user_id,created_at,updated_at,refreshed_at)
 VALUES(s,u,now()-interval '10 minutes',now(),now() AT TIME ZONE 'UTC');
 INSERT INTO auth.refresh_tokens(token,user_id,revoked,created_at,updated_at,session_id)
 VALUES('fixture-'||gen_random_uuid()::text,u::text,false,now(),now(),s);
 IF public.ai_verify_active_session_review(u,s,86400,3600) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'VALID_SESSION_DENIED'; END IF;
 IF public.ai_verify_active_session_review(other_id,s,86400,3600) IS DISTINCT FROM false
 OR public.ai_verify_active_session_review(u,s,NULL,3600) IS DISTINCT FROM false
 OR public.ai_verify_active_session_review(u,s,86400,86401) IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'SESSION_BINDING_OR_POLICY_FAILED'; END IF;
 RAISE NOTICE 'PASS: active session and identity binding';
 UPDATE auth.sessions SET not_after=now()-interval '1 second' WHERE id=s;
 IF public.ai_verify_active_session_review(u,s,86400,3600) IS DISTINCT FROM false THEN RAISE EXCEPTION 'EXPIRED_SESSION_ALLOWED'; END IF;
 UPDATE auth.sessions SET not_after=NULL,refreshed_at=(now()-interval '2 hours') AT TIME ZONE 'UTC' WHERE id=s;
 IF public.ai_verify_active_session_review(u,s,86400,3600) IS DISTINCT FROM false THEN RAISE EXCEPTION 'IDLE_SESSION_ALLOWED'; END IF;
 UPDATE auth.sessions SET refreshed_at=now() AT TIME ZONE 'UTC',created_at=now()-interval '2 days' WHERE id=s;
 IF public.ai_verify_active_session_review(u,s,86400,3600) IS DISTINCT FROM false THEN RAISE EXCEPTION 'OLD_SESSION_ALLOWED'; END IF;
 UPDATE auth.sessions SET created_at=now()-interval '10 minutes' WHERE id=s;
 UPDATE auth.users SET banned_until='infinity' WHERE id=u;
 IF public.ai_verify_active_session_review(u,s,86400,3600) IS DISTINCT FROM false THEN RAISE EXCEPTION 'BANNED_USER_ALLOWED'; END IF;
 UPDATE auth.users SET banned_until=NULL,is_anonymous=true WHERE id=u;
 IF public.ai_verify_active_session_review(u,s,86400,3600) IS DISTINCT FROM false THEN RAISE EXCEPTION 'ANONYMOUS_USER_ALLOWED'; END IF;
 UPDATE auth.users SET is_anonymous=false WHERE id=u;
 UPDATE auth.refresh_tokens SET revoked=true WHERE session_id=s;
 IF public.ai_verify_active_session_review(u,s,86400,3600) IS DISTINCT FROM false THEN RAISE EXCEPTION 'REVOKED_TOKEN_ALLOWED'; END IF;
 RAISE NOTICE 'PASS: expiry, age, idle, banned, anonymous and revoked token';
END $test$;
ROLLBACK;
DO $verify$
BEGIN
 IF to_regprocedure('public.ai_verify_active_session_review(uuid,uuid,integer,integer)') IS NOT NULL
 OR EXISTS(SELECT 1 FROM auth.sessions) OR EXISTS(SELECT 1 FROM auth.refresh_tokens)
 THEN RAISE EXCEPTION 'ROLLBACK_VERIFICATION_FAILED'; END IF;
END $verify$;
\echo SESSION REHEARSAL AND ROLLBACK PASS

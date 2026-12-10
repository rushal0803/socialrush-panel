\set ON_ERROR_STOP on
DO $fixture$ BEGIN IF current_database()<>'security_rpc_fixture' THEN RAISE EXCEPTION 'DISPOSABLE_SECURITY_FIXTURE_REQUIRED'; END IF; END $fixture$;
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,created_at timestamptz,not_after timestamptz,refreshed_at timestamp);
CREATE TABLE auth.refresh_tokens(session_id uuid,user_id varchar,revoked boolean);
INSERT INTO auth.sessions VALUES
 ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000004',now()-interval '10 minutes',null,(now()-interval '1 minute') AT TIME ZONE 'UTC'),
 ('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004',now()-interval '2 days',null,now() AT TIME ZONE 'UTC'),
 ('00000000-0000-4000-8000-000000000103','00000000-0000-4000-8000-000000000004',now()-interval '2 hours',null,(now()-interval '2 hours') AT TIME ZONE 'UTC'),
 ('00000000-0000-4000-8000-000000000104','00000000-0000-4000-8000-000000000004',now()-interval '10 minutes',now()-interval '1 minute',now() AT TIME ZONE 'UTC'),
 ('00000000-0000-4000-8000-000000000105','00000000-0000-4000-8000-000000000004',now()-interval '10 minutes',null,now() AT TIME ZONE 'UTC');
INSERT INTO auth.refresh_tokens SELECT id,user_id::text,id='00000000-0000-4000-8000-000000000105' FROM auth.sessions;
\ir ../../db/security-review/003_session_revocation_review.sql
DO $test$ BEGIN
 IF has_function_privilege('anon','public.ai_verify_active_session_review(uuid,uuid,integer,integer)','EXECUTE') OR has_function_privilege('authenticated','public.ai_verify_active_session_review(uuid,uuid,integer,integer)','EXECUTE') OR NOT has_function_privilege('service_role','public.ai_verify_active_session_review(uuid,uuid,integer,integer)','EXECUTE') THEN RAISE EXCEPTION 'SESSION_ACL_INVALID'; END IF;
END $test$;
SET ROLE service_role;
DO $test$ DECLARE u uuid:='00000000-0000-4000-8000-000000000004'; s uuid; BEGIN
 IF public.ai_verify_active_session_review(u,'00000000-0000-4000-8000-000000000101',86400,3600) IS DISTINCT FROM true THEN RAISE EXCEPTION 'VALID_SESSION_DENIED'; END IF;
 FOREACH s IN ARRAY ARRAY['00000000-0000-4000-8000-000000000102'::uuid,'00000000-0000-4000-8000-000000000103'::uuid,'00000000-0000-4000-8000-000000000104'::uuid,'00000000-0000-4000-8000-000000000105'::uuid,'00000000-0000-4000-8000-000000000106'::uuid] LOOP
  IF public.ai_verify_active_session_review(u,s,86400,3600) IS DISTINCT FROM false THEN RAISE EXCEPTION 'INVALID_SESSION_ALLOWED'; END IF;
 END LOOP;
 IF public.ai_verify_active_session_review('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000101',86400,3600) IS DISTINCT FROM false OR public.ai_verify_active_session_review(u,'00000000-0000-4000-8000-000000000101',NULL,3600) IS DISTINCT FROM false OR public.ai_verify_active_session_review(u,'00000000-0000-4000-8000-000000000101',86400,86401) IS DISTINCT FROM false THEN RAISE EXCEPTION 'SESSION_BINDING_OR_POLICY_FAILURE'; END IF;
END $test$;
RESET ROLE;
DELETE FROM auth.sessions WHERE id='00000000-0000-4000-8000-000000000101';
SET ROLE service_role;
DO $test$ BEGIN IF public.ai_verify_active_session_review('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000101',86400,3600) IS DISTINCT FROM false THEN RAISE EXCEPTION 'REVOKED_SESSION_ALLOWED'; END IF; END $test$;
RESET ROLE;
\echo PASS: session binding, service-only ACL, hard lifetime, idle timeout, expiry, token revocation, deleted session

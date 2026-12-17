\set ON_ERROR_STOP on
-- Synthetic CI database. The exact candidate requires a local socket and dedicated DB.
DO $guard$ BEGIN
 IF current_database()<>'socialrush_financial_expand_candidate' OR inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'DISPOSABLE_LOCAL_EXPAND_CLONE_REQUIRED'; END IF;
END $guard$;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
CREATE TABLE auth.users(id uuid PRIMARY KEY,is_anonymous boolean NOT NULL,deleted_at timestamptz,banned_until timestamptz);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),created_at timestamptz,not_after timestamptz,refreshed_at timestamp);
CREATE TABLE auth.refresh_tokens(session_id uuid REFERENCES auth.sessions(id),user_id varchar,revoked boolean);
CREATE TABLE public.profiles(id uuid PRIMARY KEY REFERENCES auth.users(id),balance numeric(14,2) NOT NULL,role text NOT NULL,is_blocked boolean NOT NULL);
CREATE TABLE public.orders(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES public.profiles(id),charge numeric(14,2) NOT NULL,status text NOT NULL,payment_status text NOT NULL,provider_order_id text,partial_quantity_delivered integer,delivered_count integer);
CREATE TABLE public.transactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES public.profiles(id),amount numeric(14,2) NOT NULL,type text NOT NULL,status text NOT NULL,payment_method text,description text,metadata jsonb);
CREATE TABLE public.customer_reward_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),qualifying_order_id uuid REFERENCES public.orders(id));
INSERT INTO auth.users(id,is_anonymous) VALUES
('00000000-0000-4000-8000-000000000081',false),('00000000-0000-4000-8000-000000000082',false);
INSERT INTO public.profiles VALUES ('00000000-0000-4000-8000-000000000081',0,'admin',false),('00000000-0000-4000-8000-000000000082',100,'user',false);
INSERT INTO auth.sessions VALUES ('00000000-0000-4000-8000-000000000083','00000000-0000-4000-8000-000000000081',now()-interval '10 minutes',NULL,now() AT TIME ZONE 'UTC');
INSERT INTO auth.refresh_tokens VALUES ('00000000-0000-4000-8000-000000000083','00000000-0000-4000-8000-000000000081',false);
INSERT INTO public.orders(id,user_id,charge,status,payment_status,provider_order_id,partial_quantity_delivered,delivered_count) VALUES
('00000000-0000-4000-8000-000000000981','00000000-0000-4000-8000-000000000082',50,'pending','paid',NULL,0,0),
('00000000-0000-4000-8000-000000000982','00000000-0000-4000-8000-000000000082',50,'pending','verification_pending',NULL,0,0),
('00000000-0000-4000-8000-000000000983','00000000-0000-4000-8000-000000000082',50,'pending','paid',NULL,0,0),
('00000000-0000-4000-8000-000000000984','00000000-0000-4000-8000-000000000082',50,'pending','paid','provider-fixture',0,0),
('00000000-0000-4000-8000-000000000985','00000000-0000-4000-8000-000000000082',50,'pending','paid',NULL,1,1),
('00000000-0000-4000-8000-000000000986','00000000-0000-4000-8000-000000000082',50,'pending','paid',NULL,0,0);
INSERT INTO public.customer_reward_events(qualifying_order_id) VALUES ('00000000-0000-4000-8000-000000000986');
INSERT INTO public.transactions(user_id,amount,type,status,payment_method,metadata)
SELECT user_id,CASE WHEN id='00000000-0000-4000-8000-000000000983' THEN 20 ELSE 50 END,'debit','completed','wallet',jsonb_build_object('order_id',id)
FROM public.orders WHERE payment_status='paid';

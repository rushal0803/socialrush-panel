-- The shell runner uses this file with psql --single-transaction.
\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'ai_migration_rehearsal' or exists(select 1 from pg_namespace where nspname='socialrush_ai') then
  raise exception 'REHEARSAL_DATABASE_REQUIRED';
 end if;
end $$;
\ir ../../db/ai-review/001_credit_ledger.sql
\ir ../../db/ai-review/002_generation_lifecycle.sql
\ir ../../db/ai-review/003_generation_history_attempts.sql
\ir ../../db/ai-review/004_growth_plans.sql
\ir ../../db/ai-review/005_mock_subscriptions.sql
\ir ../../db/ai-review/006_mock_agencies.sql
\ir ../../db/ai-review/007_mock_revenue.sql
\ir ../../db/ai-review/008_secure_fixture_identities.sql
\ir ../../db/ai-review/009_unified_entitlements.sql

\set ON_ERROR_STOP on
do $$ begin if current_database()<>'ai_credit_fixture' then raise exception 'Fixture database required'; end if; end $$;
\ir ../../db/ai-review/005_mock_subscriptions.sql

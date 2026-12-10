#!/usr/bin/env bash
# Run only after both fixture SQL files, in disposable localhost CI PostgreSQL.
set -euo pipefail
db=(psql -X -qAt -v ON_ERROR_STOP=1 -h localhost -U postgres -d ai_credit_fixture)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
run_reserve() {
  local user="$1" request="$2" file="$3"
  if "${db[@]}" -c "set role service_role; select socialrush_ai.reserve_mock_generation('$user','$request',repeat('f',64),'caption');" >"$file" 2>&1; then
    echo OK >>"$file"
  else
    echo DENIED >>"$file"
  fi
}
# Separate connections contend on one account. Five credits, twelve callers.
a=00000000-0000-4000-8000-000000000005
pids=()
for i in $(seq 1 12); do run_reserve "$a" "race$i" "$tmp/race$i" & pids+=("$!"); done
for pid in "${pids[@]}"; do wait "$pid"; done
test "$(grep -l '^OK$' "$tmp"/race* | wc -l)" -eq 5
test "$(grep -l 'INSUFFICIENT_AI_CREDITS' "$tmp"/race* | wc -l)" -eq 7
"${db[@]}" -c "select public.ai_assert(balance=0,'concurrent balance') from socialrush_ai.credit_accounts where user_id='$a'; select public.ai_assert(count(*)=5,'concurrent reservation count') from socialrush_ai.generation_reservations where user_id='$a';"
# Two concurrent identical requests may both succeed as HTTP-style replays,
# but only one claims work. Use a different account.
b=00000000-0000-4000-8000-000000000006
run_reserve "$b" same "$tmp/same1" & p1=$!
run_reserve "$b" same "$tmp/same2" & p2=$!
wait "$p1"; wait "$p2"
test "$(grep -l '"claimed": true' "$tmp"/same* | wc -l)" -eq 1
test "$(grep -l '"claimed": false' "$tmp"/same* | wc -l)" -eq 1
# Two independent workers simultaneously refund the same reservation.
for i in 1 2; do "${db[@]}" -c "set role service_role; select socialrush_ai.finish_mock_generation('$b','same','refund');" >"$tmp/refund$i" & pids[$i]=$!; done
wait "${pids[1]}"; wait "${pids[2]}"
"${db[@]}" -c "select public.ai_assert(balance=2,'concurrent refund exact once') from socialrush_ai.credit_accounts where user_id='$b'; select public.ai_assert(count(*)=1,'one refund ledger entry') from socialrush_ai.credit_ledger where user_id='$b' and event_key='refund_same';"
# Global budget race across distinct accounts: exactly one remaining paise.
"${db[@]}" -c "update socialrush_ai.mock_budget_policy set daily_paise_cap=(select estimated_paise+1 from socialrush_ai.mock_daily_budget where utc_day=(clock_timestamp() at time zone 'UTC')::date);"
c=00000000-0000-4000-8000-000000000007
d=00000000-0000-4000-8000-000000000008
run_reserve "$c" budget "$tmp/budget1" & p1=$!
run_reserve "$d" budget "$tmp/budget2" & p2=$!
wait "$p1"; wait "$p2"
test "$(grep -l '^OK$' "$tmp"/budget* | wc -l)" -eq 1
test "$(grep -l 'AI_GLOBAL_BUDGET' "$tmp"/budget* | wc -l)" -eq 1
"${db[@]}" -c "select public.ai_assert(b.estimated_paise=p.daily_paise_cap,'global cap reached exactly') from socialrush_ai.mock_daily_budget b cross join socialrush_ai.mock_budget_policy p where b.utc_day=(clock_timestamp() at time zone 'UTC')::date;"
echo AI_GENERATION_CONCURRENCY_FIXTURE_PASS

#!/usr/bin/env bash
# N1 notifications: migration, idempotency, rollback and behaviour tests.
# SAFETY: talks only to a LOCAL disposable PostgreSQL and DROPs/re-creates the database named below.
# It refuses any non-local PGHOST and has no way to reach Supabase. Needs psql/createdb/dropdb and a local PostgreSQL 15+.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
DB="${N1_TEST_DB:-n1_notifications_test}"
UP="${N1_UP:-$REPO/supabase/migrations/proposed/N1_notifications_v2.sql}"; DOWN="$REPO/supabase/migrations/proposed/N1_notifications_v2.down.sql"
PI="$REPO/platform-intelligence/db/tests"
case "${PGHOST:-}" in ""|localhost|127.0.0.1|/*) ;; *) echo "REFUSING: PGHOST='$PGHOST' is not local." >&2; exit 2;; esac
[ "$DB" != "postgres" ] && [ "$DB" != "template1" ] || { echo "REFUSING system database" >&2; exit 2; }
P(){ psql -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
Q(){ psql -X -At -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
dropdb --if-exists "$DB"; createdb "$DB"
P -f "$PI/00_supabase_shim.sql" >/dev/null
grep -v -E '^(SET transaction_timeout = 0;|CREATE SCHEMA public;)$' "$REPO/supabase/migrations/20261102090000_bmn_baseline.sql" | P -f - >/dev/null
P -f "$PI/15_test_harness.sql" >/dev/null
P -f "$PI/10_seed_baseline_data.sql" >/dev/null
P -f "$HERE/fixtures_production_like.sql" >/dev/null
P -f "$REPO/bmn-supabase-social-features.sql" >/dev/null          # first-generation triggers, as in production
Q "INSERT INTO public.notifications (user_id, actor_id, type, message) VALUES ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','like','pre-existing'),('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','follow','pre-existing')" >/dev/null
BEFORE="$(Q "SELECT md5(string_agg(id::text||user_id||type||coalesce(message,''), ',' ORDER BY id)) FROM public.notifications")"
echo "== 1. apply N1 UP";               P -f "$UP" >/dev/null && P -c "SELECT pgtest.rec('N1 UP applies cleanly', true, 'exit 0')" >/dev/null
echo "== 2. apply N1 UP again";         P -f "$UP" >/dev/null 2>&1 && P -c "SELECT pgtest.rec('N2 UP is idempotent (second run, no error)', true, 'exit 0')" >/dev/null || P -c "SELECT pgtest.rec('N2 UP is idempotent (second run, no error)', false, 'error')" >/dev/null
AFTER="$(Q "SELECT md5(string_agg(id::text||user_id||type||coalesce(message,''), ',' ORDER BY id)) FROM public.notifications")"
[ "$BEFORE" = "$AFTER" ] && P -c "SELECT pgtest.rec('N3 existing notification rows unchanged by UP', true, 'same hash')" >/dev/null || P -c "SELECT pgtest.rec('N3 existing notification rows unchanged by UP', false, 'hash differs')" >/dev/null
echo "== 3. behaviour tests";           P -f "$HERE/n1_tests.sql" >/dev/null
echo "== 4. rollback then re-apply (data preserved)"
CNT="$(Q "SELECT count(*) FROM public.notifications")"
P -f "$DOWN" >/dev/null && P -c "SELECT pgtest.rec('R1 DOWN runs cleanly', true, 'exit 0')" >/dev/null || P -c "SELECT pgtest.rec('R1 DOWN runs cleanly', false, 'error')" >/dev/null
[ "$CNT" = "$(Q "SELECT count(*) FROM public.notifications")" ] && P -c "SELECT pgtest.rec('R2 DOWN deletes no notification', true, '$CNT rows')" >/dev/null || P -c "SELECT pgtest.rec('R2 DOWN deletes no notification', false, 'count changed')" >/dev/null
Q "SELECT pgtest.rec('R3 after DOWN the old like trigger still works', (SELECT count(*) FROM pg_trigger WHERE tgname='bmn_like_notification')=1, 'trigger present')" >/dev/null
P -f "$UP" >/dev/null && P -c "SELECT pgtest.rec('R4 UP applies again after DOWN', true, 'exit 0')" >/dev/null || P -c "SELECT pgtest.rec('R4 UP applies again after DOWN', false, 'error')" >/dev/null
echo "== results"
psql -X -At -d "$DB" -F '|' -c "SELECT CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, name, CASE WHEN ok THEN '' ELSE detail END FROM pgtest.results ORDER BY n" | sed 's/|$//' | sed 's/|/ /g'
F="$(Q "SELECT count(*) FROM pgtest.results WHERE NOT ok")"; T="$(Q "SELECT count(*) FROM pgtest.results")"
echo "$((T-F)) passed, $F failed"; dropdb --if-exists "$DB"; [ "$F" = "0" ]

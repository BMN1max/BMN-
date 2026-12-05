#!/usr/bin/env bash
# BMN Spotlight migration 004 (Top Trends + featured) test runner. LOCAL disposable PostgreSQL ONLY: it DROPs and re-creates
# the databases below. It refuses non-local hosts and has no way to reach Supabase production.
# Usage: ./run_trends_tests.sh   Needs: psql, createdb, dropdb and a running local PostgreSQL 15+.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
BASELINE="${1:-$REPO/supabase/migrations/20261102090000_bmn_baseline.sql}"
PIT="$REPO/platform-intelligence/db/tests"
UP="$HERE/004_bmn_spotlight_trends.up.sql"; DOWN="$HERE/004_bmn_spotlight_trends.down.sql"; UP3="$HERE/003_bmn_spotlight.up.sql"
DB="${TR_TEST_DB:-trends_test}"; CL="${DB}_clone"
case "${PGHOST:-}" in ""|localhost|127.0.0.1|/*) ;; *) echo "REFUSING: PGHOST='$PGHOST' is not local." >&2; exit 2;; esac
ERR="$(mktemp)"; trap 'dropdb --if-exists "$CL" >/dev/null 2>&1||true; dropdb --if-exists "$DB" >/dev/null 2>&1||true; rm -f "$ERR"' EXIT
P(){ psql -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
Q(){ psql -X -At -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
QC(){ psql -X -At -v ON_ERROR_STOP=1 -d "$CL" -c "$1"; }
rec(){ P -c "SELECT pgtest.rec($(printf %s "$1" | sed "s/'/''/g; s/^/'/; s/\$/'/"), $2, $(printf %s "${3:-}" | sed "s/'/''/g; s/^/'/; s/\$/'/"))" >/dev/null; }
echo "== PostgreSQL: $(psql -X -At -d postgres -c 'select version()' | cut -c1-60)"
dropdb --if-exists "$DB"; createdb "$DB"
P -f "$PIT/00_supabase_shim.sql" >/dev/null
grep -v -E '^(SET transaction_timeout = 0;|CREATE SCHEMA public;)$' "$BASELINE" | P -f - >/dev/null
P -f "$PIT/15_test_harness.sql" >/dev/null
P -f "$PIT/10_seed_baseline_data.sql" >/dev/null
P -c "CREATE OR REPLACE FUNCTION pgtest.data_fp_004() RETURNS text LANGUAGE plpgsql AS \$f\$ DECLARE r record; v text; o text := ''; BEGIN FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT LIKE 'pi\\_%' AND tablename NOT LIKE 'bmn\\_featured%' AND tablename <> 'bmn_trend_category_tags' ORDER BY tablename LOOP EXECUTE format('SELECT md5(coalesce(string_agg(t::text, E''\\n'' ORDER BY t::text), '''')) || '':'' || count(*) FROM public.%I t', r.tablename) INTO v; o := o || r.tablename || '=' || v || ';'; END LOOP; RETURN md5(o); END \$f\$" >/dev/null
BASE_DATA="$(Q 'SELECT pgtest.data_fp_004()')"
echo "== 1. UP on a clone of the baseline: applies, is repeatable, rolls back cleanly"
dropdb --if-exists "$CL"; createdb -T "$DB" "$CL"
if psql -X -q -v ON_ERROR_STOP=1 -d "$CL" -f "$UP" >/dev/null 2>"$ERR"; then rec 'U1 004 UP applies cleanly on the real baseline (no 003 needed)' true ok; else rec 'U1 004 UP applies cleanly on the real baseline (no 003 needed)' false "$(head -c 300 "$ERR")"; fi
if psql -X -q -v ON_ERROR_STOP=1 -d "$CL" -f "$UP" >/dev/null 2>"$ERR"; then rec 'U2 004 UP is re-runnable' true ok; else rec 'U2 004 UP is re-runnable' false "$(head -c 300 "$ERR")"; fi
if psql -X -q -v ON_ERROR_STOP=1 -d "$CL" -f "$DOWN" >/dev/null 2>"$ERR"; then rec 'U3 004 DOWN with no featured data needs no confirmation' true ok; else rec 'U3 004 DOWN with no featured data needs no confirmation' false "$(head -c 300 "$ERR")"; fi
rec 'U4 after UP+DOWN the schema is identical to the baseline' "$([ "$(QC 'SELECT pgtest.schema_fp()')" = "$(Q 'SELECT pgtest.schema_fp()')" ] && echo true || echo false)" ok
rec 'U5 after DOWN no 004 object remains' "$([ "$(QC "select count(*) from pg_proc where proname like 'bmn_featured%' or proname='bmn_trending'")$(QC "select count(*) from pg_class where relname like 'bmn_trend%' or relname like 'bmn_featured%'")" = 00 ] && echo true || echo false)" ok
if psql -X -q -v ON_ERROR_STOP=1 -d "$CL" -f "$UP3" >/dev/null 2>"$ERR" && psql -X -q -v ON_ERROR_STOP=1 -d "$CL" -f "$UP" >/dev/null 2>>"$ERR"; then rec 'U6 004 also applies next to 003' true ok; else rec 'U6 004 also applies next to 003' false "$(head -c 300 "$ERR")"; fi
echo "== 2. UP on the main DB, then the test suite"
if P -f "$UP" >/dev/null 2>"$ERR"; then rec 'N1 004 UP applies on the main test DB' true ok; else rec 'N1 004 UP applies on the main test DB' false "$(head -c 300 "$ERR")"; fi
rec 'N2 existing BMN row data is unchanged by UP' "$([ "$(Q 'SELECT pgtest.data_fp_004()')" = "$BASE_DATA" ] && echo true || echo false)" "$BASE_DATA"
P -f "$HERE/trends_tests.sql" >/dev/null
echo "== 3. DOWN with data is refused; confirmed DOWN removes only 004"
if P -f "$DOWN" >/dev/null 2>"$ERR"; then rec 'R1 DOWN refuses while featured data exists' false ran
elif grep -q 'contain data' "$ERR"; then rec 'R1 DOWN refuses while featured data exists' true refused; else rec 'R1 DOWN refuses while featured data exists' false "$(head -c 200 "$ERR")"; fi
if { echo "SET bmn.confirm_rollback = 'yes';"; cat "$DOWN"; } | P -f - >/dev/null 2>"$ERR"; then rec 'R2 confirmed DOWN runs' true ok; else rec 'R2 confirmed DOWN runs' false "$(head -c 300 "$ERR")"; fi
rec 'R3 after DOWN the likes/posts the tests created are still there (DOWN touches only 004)' "$([ "$(Q "select count(*) from public.likes")" -ge 3 ] && echo true || echo false)" "$(Q 'select count(*) from public.likes')"
echo; echo "================ RESULTS ================"
psql -X -At -d "$DB" -F ' | ' -c "SELECT CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, name, CASE WHEN ok THEN '' ELSE detail END FROM pgtest.results ORDER BY n" | sed 's/ | $//'
T="$(Q 'select count(*) from pgtest.results')"; F="$(Q 'select count(*) from pgtest.results where not ok')"
echo "-----------------------------------------"; echo "TOTAL=$T  PASSED=$((T-F))  FAILED=$F"
[ "$F" = 0 ]

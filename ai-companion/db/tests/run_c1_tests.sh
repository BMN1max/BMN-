#!/bin/bash
# Runs C1_companion_engine.sql, C2_companion_conversations.sql and C3_companion_eligibility.sql, and their tests on a THROWAWAY local PostgreSQL 16. Never touches production or Supabase.
# usage (repo root):  bash ai-companion/db/tests/run_c1_tests.sh      needs the postgresql-16 server binaries and root (or a postgres user)
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"
PGB=${PGB:-/usr/lib/postgresql/16/bin}; D=${PGDIR:-/tmp/pgc1}; PORT=${PGPORT_C1:-5498}
BASE="$ROOT/supabase/migrations/20261102090000_bmn_baseline.sql"
STUBS="$ROOT/tests/batch3/sql/00_supabase_stubs.sql"     # roles anon / authenticated / service_role and auth.uid(), copied from the existing test harness
pg() { su postgres -c "$*"; }
chmod -R a+rX "$ROOT" 2>/dev/null
if ! pg "$PGB/pg_isready -h $D -p $PORT" >/dev/null 2>&1; then
  [ -d $D/d ] || { mkdir -p $D; chown postgres $D; pg "$PGB/initdb -D $D/d >/dev/null"; }
  rm -f $D/d/postmaster.pid
  pg "$PGB/pg_ctl -D $D/d -o '-p $PORT -k $D' -l $D/log start >/dev/null"; sleep 2
fi
PSQL="psql -h $D -p $PORT -X -q"
pg "$PSQL -d postgres -At -c 'DROP DATABASE IF EXISTS c1_t' -c 'CREATE DATABASE c1_t'" 2>&1 | grep -v NOTICE
q() { local out rc; out=$(pg "$PSQL -d c1_t -v ON_ERROR_STOP=1 $*" 2>&1); rc=$?; [ -n "$out" ] && echo "$out" | grep -v "^$"; return $rc; }   # returns psql's own exit status
pg "$PSQL -d c1_t -f $STUBS" 2>&1 | grep -ivE "NOTICE|wal_level|HINT|^$"
pg "$PSQL -d c1_t -c 'DROP SCHEMA IF EXISTS public CASCADE'" >/dev/null 2>&1
pg "$PSQL -d c1_t -f $BASE" 2>&1 | grep -ivE "NOTICE|transaction_timeout|^$" | head -5      # the baseline has one PG17-only SET; harmless on 16
pg "$PSQL -d c1_t -c 'GRANT USAGE ON SCHEMA public, auth TO anon,authenticated,service_role' -c 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role' -c 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon,authenticated,service_role' -c 'GRANT ALL ON ALL TABLES IN SCHEMA public TO anon,authenticated,service_role' -c 'GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO anon,authenticated,service_role'" >/dev/null 2>&1
snap() { pg "$PSQL -d c1_t -At -c \"select 'T:'||tablename from pg_tables where schemaname='public' union all select 'P:'||tablename||':'||policyname from pg_policies where schemaname='public' union all select 'F:'||p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' union all select 'C:'||table_name||'.'||column_name from information_schema.columns where table_schema='public' and table_name not like 'companion_%' order by 1\""; }
snap > /tmp/c1_snap_before.txt
echo "--- apply C1 (first run)";  q -f "$ROOT/ai-companion/db/proposed/C1_companion_engine.sql" || echo "FAILED first run"
echo "--- apply C1 (second run: must be a no-op)"; q -f "$ROOT/ai-companion/db/proposed/C1_companion_engine.sql" || echo "FAILED second run"
echo "--- tests"; OUT=$(q -f "$HERE/c1_tests.sql"); echo "$OUT" | grep -E "PASS|FAIL|ERROR"
echo "PASS count: $(echo "$OUT" | grep -c PASS)   FAIL/ERROR count: $(echo "$OUT" | grep -c -E 'FAIL|ERROR')"
echo "--- apply C2 (first run, then second run: must be a no-op)"
q -f "$ROOT/ai-companion/db/proposed/C2_companion_conversations.sql" || echo "FAILED C2 first run"
q -f "$ROOT/ai-companion/db/proposed/C2_companion_conversations.sql" || echo "FAILED C2 second run"
echo "--- C2 tests"; OUT2=$(q -f "$HERE/c2_tests.sql"); echo "$OUT2" | grep -E "PASS|FAIL|ERROR"
echo "C2 PASS count: $(echo "$OUT2" | grep -c PASS)   FAIL/ERROR count: $(echo "$OUT2" | grep -c -E 'FAIL|ERROR')"
echo "--- apply C3 (first run, then second run: must be a no-op)"
q -f "$ROOT/ai-companion/db/proposed/C3_companion_eligibility.sql" || echo "FAILED C3 first run"
q -f "$ROOT/ai-companion/db/proposed/C3_companion_eligibility.sql" || echo "FAILED C3 second run"
echo "--- C3 tests"; OUT3=$(q -f "$HERE/c3_tests.sql"); echo "$OUT3" | grep -E "PASS|FAIL|ERROR"
echo "C3 PASS count: $(echo "$OUT3" | grep -c PASS)   FAIL/ERROR count: $(echo "$OUT3" | grep -c -E 'FAIL|ERROR')"
q -f "$ROOT/ai-companion/db/proposed/C3_companion_eligibility.down.sql" >/dev/null
echo "after C3 rollback: $(pg "$PSQL -d c1_t -At -c \"select count(*) from pg_tables where tablename like 'companion_eligibility%'\"") C3 tables left, $(pg "$PSQL -d c1_t -At -c \"select count(*) from pg_proc where proname in ('companion_is_owner','companion_is_eligible','companion_find_member','companion_set_eligibility','companion_list_eligibility')\"") C3 functions left"
echo "--- C2 rollback (C1 must remain intact and usable)"
q -f "$ROOT/ai-companion/db/proposed/C2_companion_conversations.down.sql" >/dev/null
echo "after C2 rollback: $(pg "$PSQL -d c1_t -At -c \"select count(*) from pg_tables where tablename in ('companion_conversations','companion_profiles')\"") C2 tables left; conversation_id column left: $(pg "$PSQL -d c1_t -At -c \"select count(*) from information_schema.columns where table_name='companion_messages' and column_name='conversation_id'\"")"
q -f "$ROOT/ai-companion/db/proposed/C2_companion_conversations.sql" && echo "C2 re-apply OK"
echo "--- rollback, then compare existing objects with the snapshot taken before C1"
q -f "$ROOT/ai-companion/db/proposed/C2_companion_conversations.down.sql" >/dev/null   # C2 first, then C1 (reverse order)
q -f "$ROOT/ai-companion/db/proposed/C1_companion_engine.down.sql" >/dev/null
echo "companion objects left after rollback: $(pg "$PSQL -d c1_t -At -c \"select count(*) from pg_tables where tablename like 'companion_%'\"") tables, $(pg "$PSQL -d c1_t -At -c \"select count(*) from pg_proc where proname like 'companion_%'\"") functions"
snap > /tmp/c1_snap_after.txt
diff /tmp/c1_snap_before.txt /tmp/c1_snap_after.txt >/dev/null && echo "existing tables/policies/functions/columns: IDENTICAL before and after (C1 changed nothing that existed)" || { echo "DIFFERENCE found:"; diff /tmp/c1_snap_before.txt /tmp/c1_snap_after.txt | head; }
echo "--- re-apply after rollback"; q -f "$ROOT/ai-companion/db/proposed/C1_companion_engine.sql" && q -f "$ROOT/ai-companion/db/proposed/C2_companion_conversations.sql" && q -f "$ROOT/ai-companion/db/proposed/C3_companion_eligibility.sql" && echo "re-apply of C1, C2 then C3 OK"

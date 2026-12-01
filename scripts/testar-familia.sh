#!/usr/bin/env bash
# Testa o módulo Família num Postgres LOCAL e descartável, com dados fictícios.
# Uso: PGHOST=/tmp PGPORT=5433 PGUSER=postgres scripts/testar-familia.sh
set -euo pipefail
cd "$(dirname "$0")/../supabase/familia"
DB=familia_teste_$$
createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f teste/base_simulada.sql
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f 001_familia.sql
psql -qtA -v ON_ERROR_STOP=1 -d "$DB" -f teste/testes_isolamento.sql 2>&1 | grep -v "^$" | sed 's/^psql:[^ ]* NOTICE:  //'
# desfazer precisa deixar o banco como estava
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f 001_familia_desfazer.sql
restos=$(psql -tA -d "$DB" -c "select count(*) from pg_tables where schemaname='public' and (tablename like 'fam\_%' or tablename like 'pf\_%' or tablename like 'casa\_%' or tablename='hist_alteracoes')")
antigos=$(psql -tA -d "$DB" -c "select count(*) from public.fin_movimentos")
[ "$restos" = 0 ] && [ "$antigos" = 4 ] && echo "ok  desfazer remove só o que é novo e mantém os dados antigos"

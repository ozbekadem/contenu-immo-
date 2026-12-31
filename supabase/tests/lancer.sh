#!/usr/bin/env bash
# Lance les tests SQL sur un PostgreSQL local (base jetable « linkimmo_test »).
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
dropdb --if-exists linkimmo_test && createdb linkimmo_test
$PSQL -d linkimmo_test -f tests/00_simulation_supabase.sql
$PSQL -d linkimmo_test -f migrations/0001_schema.sql
$PSQL -d linkimmo_test -f migrations/0001_schema.sql   # ré-exécutable sans erreur
$PSQL -d linkimmo_test -f migrations/0003_notifications.sql
$PSQL -d linkimmo_test -f migrations/0003_notifications.sql
$PSQL -d linkimmo_test -f tests/10_tests_sync.sql
$PSQL -d linkimmo_test -f tests/20_tests_notifications.sql
# Étape 7 (version de test : pas encore appliqué en production)
$PSQL -d linkimmo_test -f migrations/0004_notifications_etape7.sql
$PSQL -d linkimmo_test -f migrations/0004_notifications_etape7.sql
$PSQL -d linkimmo_test -f tests/30_tests_notifications_etape7.sql
$PSQL -d linkimmo_test -f migrations/0005_inscriptions_fermees.sql
$PSQL -d linkimmo_test -f tests/40_tests_inscriptions.sql
$PSQL -d linkimmo_test -f migrations/0006_acces_reserves.sql
$PSQL -d linkimmo_test -f migrations/0006_acces_reserves.sql
$PSQL -d linkimmo_test -f tests/50_tests_acces_reserves.sql
echo '✅ Tests SQL des étapes 7 (notifications) et sécurité (inscriptions) passés.'

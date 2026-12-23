#!/usr/bin/env bash
# Stockage S3 LOCAL de test (MinIO dans Docker), réglé comme le compartiment Backblaze B2 prévu :
# versions conservées, verrouillage des objets en mode CONFORMITÉ 30 jours, effacement des anciennes versions après 31 jours,
# et une clé « sauvegarde » limitée (pas de suppression définitive de version, pas de contournement du verrou).
# Aucune donnée réelle, aucun compte externe.  Usage : tests/outils/s3-test.sh [demarrer|arreter]
set -euo pipefail
NAME=mpm-s3-test; BUCKET=mypinmap-sauvegardes
ROOT_USER=proprietaire-b2-test; ROOT_PASS=Cle-maitresse-B2-test-2026
if [ "${1:-demarrer}" = arreter ]; then docker rm -f $NAME >/dev/null 2>&1 || true; exit 0; fi
docker rm -f $NAME >/dev/null 2>&1 || true
docker run -d --name $NAME -p 9000:9000 -e MINIO_ROOT_USER=$ROOT_USER -e MINIO_ROOT_PASSWORD=$ROOT_PASS bitnamilegacy/minio:latest >/dev/null
for i in $(seq 1 30); do docker exec $NAME mc alias set loc http://127.0.0.1:9000 $ROOT_USER $ROOT_PASS >/dev/null 2>&1 && break; sleep 1; done
mc() { docker exec -i $NAME mc "$@"; }
mc mb --with-lock loc/$BUCKET >/dev/null
mc retention set --default COMPLIANCE 30d loc/$BUCKET >/dev/null
mc ilm rule add --noncurrent-expire-days 31 --expire-delete-marker loc/$BUCKET >/dev/null
cat <<JSON | docker exec -i $NAME sh -c 'cat > /tmp/sauvegarde.json'
{"Version":"2012-10-17","Statement":[
 {"Effect":"Allow","Action":["s3:ListBucket","s3:GetBucketLocation","s3:GetBucketObjectLockConfiguration","s3:GetBucketVersioning"],"Resource":["arn:aws:s3:::$BUCKET"]},
 {"Effect":"Allow","Action":["s3:GetObject","s3:PutObject","s3:DeleteObject","s3:GetObjectRetention","s3:PutObjectRetention"],"Resource":["arn:aws:s3:::$BUCKET/*"]}
]}
JSON
mc admin policy create loc sauvegarde-limitee /tmp/sauvegarde.json >/dev/null
mc admin user add loc cle-sauvegarde-test Cle-service-stockage-test-2026 >/dev/null
mc admin policy attach loc sauvegarde-limitee --user cle-sauvegarde-test >/dev/null
echo "Stockage de test prêt : http://127.0.0.1:9000/$BUCKET (verrou conformité 30 jours)"

#!/bin/sh
# Copia de seguridad de PostgreSQL (formato custom, comprimido).
# Uso: scripts/backup.sh                              (con Docker Compose)
#      DATABASE_URL=postgres://... scripts/backup.sh  (servidor sin Docker)
# Programar diariamente con cron, p. ej.: 0 2 * * * cd /opt/siga && scripts/backup.sh
# Los respaldos antiguos se depuran con la política de retención descrita en docs/despliegue.md.
set -eu
DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$DIR"
FILE="$DIR/siga-$(date +%Y%m%d-%H%M%S).dump"
if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump --format=custom --no-owner "$DATABASE_URL" > "$FILE"
else
  docker compose exec -T db sh -c 'pg_dump --format=custom --no-owner -U "$POSTGRES_USER" siga' > "$FILE"
fi
echo "Respaldo creado: $FILE"

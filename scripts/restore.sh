#!/bin/sh
# Restaura un respaldo creado con backup.sh. ¡Reemplaza los datos actuales!
# Uso: scripts/restore.sh backups/siga-AAAAMMDD-HHMMSS.dump
set -eu
FILE="${1:?Indique el archivo .dump}"
printf "Esto reemplazará la base de datos actual con %s. Escriba SI para continuar: " "$FILE"
read -r OK
[ "$OK" = "SI" ] || { echo "Cancelado"; exit 1; }
if [ -n "${DATABASE_URL:-}" ]; then
  pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" "$FILE"
else
  docker compose exec -T db sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d siga' < "$FILE"
fi
echo "Restauración completada."

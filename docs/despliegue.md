# Despliegue en producción

## Requisitos del servidor

- VPS Linux (2 vCPU, 2-4 GB RAM, 40 GB SSD es suficiente para una asociación).
- Docker Engine 24+ con el plugin Compose.
- Un dominio y HTTPS (obligatorio: la cookie de sesión se marca `Secure` en producción).

## Pasos

```bash
git clone <repositorio> /opt/siga && cd /opt/siga
cp compose.env.example .env        # editar: contraseñas y JWT_SECRET aleatorios, PUBLIC_URL=https://su-dominio
docker compose up -d --build       # las migraciones se aplican al arrancar la API
# Administrador inicial (la contraseña no queda en el historial si se usa read -s):
read -s ADMIN_PASSWORD && export ADMIN_PASSWORD
docker compose exec -e ADMIN_EMAIL=admin@su-dominio -e ADMIN_PASSWORD -e ADMIN_NOMBRE="Nombre" \
  api node dist/cli.js create-admin
```

Coloque un proxy inverso con HTTPS delante del contenedor `web` (Caddy es lo más sencillo):

```
su-dominio.com {
  reverse_proxy localhost:8080
}
```

> La semilla de demostración (`db:seed`) se niega a ejecutarse con `NODE_ENV=production`.

## Variables de entorno

Ver [`apps/api/.env.example`](../apps/api/.env.example). En producción son obligatorias
`DATABASE_URL` y `JWT_SECRET` (≥ 32 caracteres); la API no arranca si faltan o son inválidas.

## Copias de seguridad

- Respaldo: `scripts/backup.sh` (genera `backups/siga-AAAAMMDD-HHMMSS.dump`).
- Programación diaria (cron): `0 2 * * * cd /opt/siga && scripts/backup.sh >> backups/backup.log 2>&1`
- Retención sugerida: 14 diarios en el servidor + copia semanal fuera del servidor
  (otro proveedor o almacenamiento de objetos). Depure los archivos antiguos manualmente o con
  una regla de ciclo de vida del almacenamiento.
- Restauración: `scripts/restore.sh backups/siga-....dump` (pide confirmación).
- **Pruebe la restauración** en un entorno aparte al menos una vez al mes.

## Actualizaciones

```bash
scripts/backup.sh && git pull && docker compose up -d --build
```

Las migraciones nuevas se aplican automáticamente; las ya aplicadas están protegidas por
checksum (si alguien modifica una migración antigua, la API se niega a arrancar).

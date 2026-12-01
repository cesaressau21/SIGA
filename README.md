# SIGA — Sistema Integral de Gestión Agrícola

Aplicación para digitalizar la administración de una asociación agrícola: productores, cosechas,
lotes con código QR, inventarios por bodega, trazabilidad, mermas, jornaleros, pagos y reportes.

> **Estado:** fases 1-6 operativas (ver [ROADMAP.md](ROADMAP.md)). La app móvil con trabajo sin
> conexión está planificada en la fase 7.

## Arquitectura

| Carpeta | Contenido |
| --- | --- |
| `apps/api` | API REST (Node.js, Express 5, TypeScript) |
| `apps/web` | Aplicación web (React 19, Vite, Tailwind CSS 4, TanStack Query, Recharts) |
| `packages/shared` | Tipos, validaciones (zod), catálogos y matriz de permisos compartidos |
| `database/migrations` | Migraciones SQL de PostgreSQL |
| `docs` | Documentación técnica |
| `scripts` | Respaldo y restauración de la base de datos |

Detalles: [arquitectura](docs/arquitectura.md) · [base de datos](docs/base-de-datos.md) ·
[API](docs/api.md) · [roles y permisos](docs/roles-permisos.md) ·
[sincronización offline](docs/sincronizacion-offline.md) · [despliegue](docs/despliegue.md)

## Requisitos

- Node.js 20.12 o superior (probado con Node 24) y npm 10+
- Opcional: Docker con Compose (entorno con PostgreSQL real)

## Ejecución local (sin Docker)

Sin `DATABASE_URL`, la API usa **PGlite**: PostgreSQL real embebido, con datos en
`apps/api/.data/pglite`. Es sólo para desarrollo.

```bash
npm install
cp apps/api/.env.example apps/api/.env      # y defina un JWT_SECRET aleatorio
npm run db:seed                             # migraciones + datos de demostración
npm run dev                                 # API :4000 y web :5173
```

Abra http://localhost:5173. Los usuarios demo (`admin@siga.local`, `encargado@siga.local`,
`trabajador@siga.local`, `consulta@siga.local`) usan la contraseña definida en `DEMO_PASSWORD`
de `apps/api/.env`.

### Con PostgreSQL local

Cree la base `siga` y defina `DATABASE_URL=postgres://usuario:clave@localhost:5432/siga` en
`apps/api/.env`. Las migraciones se aplican al iniciar la API o con `npm run db:migrate`.

## Ejecución con Docker

```bash
cp compose.env.example .env     # cambie contraseñas y JWT_SECRET
docker compose up -d --build    # http://localhost:8080
docker compose exec -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... api node dist/cli.js create-admin
```

## Variables de entorno (API)

| Variable | Descripción |
| --- | --- |
| `DATABASE_URL` | Conexión PostgreSQL. Obligatoria en producción |
| `PGLITE_DATA_DIR` | Carpeta de PGlite cuando no hay `DATABASE_URL` (desarrollo) |
| `JWT_SECRET` | Secreto de firma (≥ 32 caracteres) |
| `ACCESS_TOKEN_TTL_MIN` / `REFRESH_TOKEN_TTL_DAYS` | Vigencia de sesiones (15 min / 7 días) |
| `CORS_ORIGINS` | Orígenes permitidos, separados por coma |
| `BCRYPT_ROUNDS` | Coste del hash de contraseñas (12) |
| `TRUST_PROXY` | Número de proxies delante de la API (1 detrás de nginx) |
| `APP_TIMEZONE` | Zona horaria de fechas y horas en reportes exportados (`America/Mexico_City`) |
| `DEMO_PASSWORD` | Contraseña de usuarios demo (sólo desarrollo) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NOMBRE` | Para `create-admin` |

## Scripts

| Comando | Acción |
| --- | --- |
| `npm run dev` | API y web en modo desarrollo |
| `npm test` | Pruebas automatizadas de la API |
| `npm run typecheck` | Verificación de tipos en todos los paquetes |
| `npm run build` | Build de producción de API y web |
| `npm run db:migrate` / `npm run db:seed` | Migraciones / datos demo |
| `npm run db:create-admin -w @siga/api` | Crea o restablece un administrador |

## Seguridad

Contraseñas con bcrypt · JWT corto + refresco rotativo en cookie httpOnly · bloqueo tras 5 intentos
· permisos verificados en el servidor · consultas parametrizadas · validación zod en cliente y
servidor · movimientos de inventario inmutables · bitácora de acciones · secretos sólo en variables
de entorno. Respaldos: [docs/despliegue.md](docs/despliegue.md#copias-de-seguridad).

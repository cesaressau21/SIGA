# Arquitectura de SIGA

## 1. Análisis del entorno inicial

- Directorio de trabajo vacío (sin trabajo previo que preservar).
- Herramientas disponibles en la máquina de desarrollo: Node.js 24, npm 11, Git.
- **No** hay Docker ni PostgreSQL instalados localmente. Por ello el backend soporta dos
  controladores de base de datos con el mismo SQL:
  - `postgres` (producción y Docker): `pg` con pool de conexiones.
  - `pglite` (desarrollo sin Docker y pruebas automatizadas): PostgreSQL real compilado a
    WebAssembly ([PGlite](https://pglite.dev)). Ejecuta las mismas migraciones, triggers,
    secuencias y restricciones que el servidor real; no es una simulación.

## 2. Decisiones técnicas

| Tema | Decisión | Motivo |
| --- | --- | --- |
| Monorepo | npm workspaces | Viene con Node; sin herramientas extra. |
| Backend | Express 5 + TypeScript estricto | Requerido; Express 5 propaga errores de funciones `async`. |
| Acceso a datos | SQL parametrizado sin ORM | Control total de transacciones y bloqueos de inventario; sin dependencias pesadas. |
| Migraciones | Archivos `.sql` numerados en `database/migrations` + runner propio | Legibles, revisables y ejecutables con `psql` si hace falta. |
| Validación | `zod` en `packages/shared` | Los mismos esquemas validan en web, móvil y API. |
| Contraseñas | `bcryptjs` (coste 12) | Hash seguro sin compilación nativa (funciona en Windows/Linux/Docker). |
| Sesiones | JWT de acceso (15 min) + token de refresco rotativo (hash SHA-256 en BD) | Revocable; el refresco web viaja en cookie `httpOnly`. |
| Web | React 19 + Vite + Tailwind CSS 4 + React Router + TanStack Query | Estándar, rápido, caché de datos y estados de carga simples. |
| Gráficas | Recharts | Declarativo, ligero para React. |
| QR | `qrcode.react` (generación) y lector por cámara (fase 4) | El QR contiene el código del lote; la consulta siempre va al backend. |
| Móvil | Expo + React Native + SQLite local (fase 7) | Cola offline con identificadores UUID generados en el dispositivo. |
| PDF / Excel | `pdfkit` y `exceljs` en el backend (fase 6) | Los reportes se calculan en el servidor con datos reales. |

## 3. Vista general

```
┌──────────────┐   ┌──────────────┐
│  apps/web    │   │ apps/mobile  │  (Expo, cola offline en SQLite)
│ React+Vite   │   │ React Native │
└──────┬───────┘   └──────┬───────┘
       │ HTTPS /api (JSON, JWT)   │  POST /api/sync (lotes de operaciones idempotentes)
       └───────────┬──────────────┘
            ┌──────▼───────┐
            │   apps/api   │ Express: rutas → validación (zod) → permisos → servicio → SQL
            └──────┬───────┘
            ┌──────▼───────┐
            │ PostgreSQL   │ restricciones, triggers, secuencias, transacciones
            └──────────────┘
packages/shared: tipos, esquemas zod, catálogos (unidades, estados), matriz de permisos.
```

## 4. Capas del backend

```
apps/api/src
├── config/        variables de entorno validadas con zod
├── db/            adaptador (pg | pglite), migrador, semilla de demostración
├── lib/           errores HTTP, auditoría, paginación, utilidades
├── middleware/    autenticación, autorización, validación, manejo de errores
└── modules/<m>/   routes.ts (HTTP)  +  service.ts (reglas de negocio + SQL)
```

- **Rutas**: sólo traducen HTTP ↔ servicio, aplican `requireAuth` y `can(modulo, accion)`.
- **Servicios**: reglas de negocio; toda operación que toca inventario corre dentro de
  `db.transaction()` y usa bloqueos de fila (`SELECT … FOR UPDATE`) o actualizaciones
  condicionales (`UPDATE … WHERE cantidad >= $1`).
- **Base de datos**: última línea de defensa (CHECK, FK, UNIQUE, triggers que impiden
  editar o borrar movimientos de inventario).

## 5. Módulos y dependencias

```
auth ─► usuarios
productores ─► cultivos (productor_cultivos)
cosechas ─► productores, cultivos, usuarios
lotes ─► cosechas, bodegas, inventario/movimientos
inventario (movimientos) ─► lotes, bodegas
calidad ─► lotes            mermas ─► lotes, inventario (genera movimiento "merma")
jornaleros ◄─ jornadas ─► actividades/tarifas, cultivos
pagos ─► jornadas (cada jornada se paga una sola vez)
reportes / dashboard ─► lectura de todos los anteriores
sync (móvil) ─► cosechas, jornadas, calidad, mermas (operaciones idempotentes)
```

Orden de implementación (ver `ROADMAP.md`): auth/usuarios → productores/cultivos →
cosechas → bodegas/lotes → inventario → calidad/mermas → jornaleros/jornadas/pagos →
reportes → móvil.

## 6. Estructura de carpetas

```
SIGA/
├── apps/
│   ├── api/        backend Express (src/, tests/)
│   ├── web/        aplicación web React
│   └── mobile/     aplicación Expo (fase 7)
├── packages/
│   └── shared/     tipos, validaciones y permisos compartidos
├── database/
│   └── migrations/ SQL versionado
├── docs/           documentación técnica y funcional
├── docker-compose.yml
├── ROADMAP.md
└── README.md
```

## 7. Riesgos técnicos y mitigaciones

### Inventario

| Riesgo | Mitigación |
| --- | --- |
| Dos usuarios descuentan el mismo lote a la vez → existencias negativas | `UPDATE inventario SET cantidad = cantidad - $1 WHERE … AND cantidad >= $1`; si no afecta filas, se rechaza. `CHECK (cantidad >= 0)` como red de seguridad. |
| Se asignan más lotes que lo cosechado | Al crear un lote se bloquea la cosecha (`FOR UPDATE`) y se valida la suma de lotes. |
| Existencias editadas "a mano" | No existe endpoint para editar `inventario`; sólo los movimientos la modifican, en la misma transacción. Los movimientos son inmutables (trigger); las correcciones se hacen con movimientos de `ajuste` auditados. |
| Mezclar unidades (kg vs cajas) | Cada lote hereda la unidad de su cosecha; los totales se agrupan por unidad. |
| Interbloqueos en transferencias | Bloqueo en orden determinista (por `bodega_id`) dentro de la transacción. |

### Sincronización offline

| Riesgo | Mitigación |
| --- | --- |
| Reenvío de la misma operación (red intermitente) → duplicados | Cada registro creado en el móvil lleva `client_id` (UUID v4) con índice `UNIQUE`; el servidor responde con el registro existente (idempotencia). |
| Conflictos (p. ej. merma sobre un lote ya distribuido) | El servidor es la fuente de verdad: valida cada operación como si fuera en línea. Operaciones rechazadas quedan en el móvil como "con conflicto" con el motivo, para que el encargado las corrija; nunca se descartan en silencio. |
| Catálogos desactualizados en el dispositivo | Descarga incremental de catálogos (`updated_at`) antes de enviar la cola. |
| Reloj del dispositivo incorrecto | Se guarda fecha del evento (dispositivo) y `created_at` (servidor); la fecha del evento se valida contra rangos razonables. |
| Pérdida de la cola local | SQLite persistente; la cola sólo se vacía tras confirmación del servidor. |

Detalle completo en [`sincronizacion-offline.md`](sincronizacion-offline.md).

### Otros

- **Tokens robados**: acceso corto (15 min), refresco rotativo con detección de reutilización
  (si se reutiliza un token revocado se cierran todas las sesiones del usuario).
- **Fuerza bruta**: límite de intentos por IP y bloqueo temporal por usuario.
- **Usuarios con poca experiencia digital**: formularios cortos, valores por defecto
  (fecha de hoy, unidad del cultivo), mensajes de error en lenguaje claro.

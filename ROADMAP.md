# ROADMAP de SIGA

Leyenda: ✅ terminado y verificado · 🟡 parcial · ⬜ pendiente

## Estado actual (2026-11-18)

**Fases 1, 2 y 3 terminadas.** La API, la base de datos y la web funcionan de punta a punta:
inicio de sesión, permisos, productores, cultivos, bodegas, cosechas, generación de lotes con
QR, trazabilidad por código y panel principal con datos reales. 28 pruebas automatizadas pasan
(`npm test`) sobre PostgreSQL embebido (PGlite) con todas las migraciones.

**Pendiente de verificar:** el entorno Docker (`docker compose up`) no se ha podido probar en la
máquina de desarrollo porque no tiene Docker instalado. Los Dockerfiles y `docker-compose.yml`
están escritos; el build de producción de la API (`npm run build`) y su CLI sí se probaron.

**Siguiente paso:** Fase 4 — movimientos de inventario (salidas y transferencias), revisiones de
calidad, mermas y lectura de QR con cámara. El esquema de BD ya existe (migración 002).

---

## Fase 1 — Análisis y arquitectura ✅

- ✅ Análisis del entorno y requisitos → [`docs/arquitectura.md`](docs/arquitectura.md)
- ✅ Arquitectura, módulos y dependencias, estructura de carpetas
- ✅ Esquema relacional completo → [`docs/base-de-datos.md`](docs/base-de-datos.md)
- ✅ Riesgos de inventario y sincronización offline → [`docs/sincronizacion-offline.md`](docs/sincronizacion-offline.md)

## Fase 2 — Infraestructura ✅

- ✅ Monorepo npm workspaces (`apps/api`, `apps/web`, `packages/shared`, `database`, `docs`)
- ✅ API Express 5 + TypeScript estricto, manejo centralizado de errores, helmet, CORS, límite de intentos
- ✅ Adaptador de BD (`pg` en producción / PGlite en desarrollo y pruebas), migraciones SQL con checksum
- ✅ Autenticación: bcrypt, JWT de acceso 15 min, refresco rotativo con detección de reutilización, bloqueo por intentos
- ✅ Roles y permisos por módulo/acción validados en backend
- ✅ Bitácora de auditoría
- 🟡 Docker: Dockerfiles API/web, `docker-compose.yml`, nginx — **escrito, sin probar** (no hay Docker en la máquina de desarrollo)
- ✅ Scripts de respaldo/restauración (`scripts/`)

## Fase 3 — Desarrollo inicial ✅

- ✅ Panel principal: indicadores, 5 gráficas, existencias por bodega, actividad reciente, filtros (fechas, cultivo, productor)
- ✅ Usuarios: alta, edición, rol, activación, cambio de contraseña
- ✅ Productores: alta, edición, activación, cultivos con superficie, historial y producción acumulada
- ✅ Cultivos: catálogo (Mango, Chile, Jitomate iniciales), alta, edición, desactivación
- ✅ Bodegas: alta, edición, existencias (no se desactiva con existencias)
- ✅ Cosechas: registro con código único, responsable, idempotencia por `clientId`, edición protegida
- ✅ Lotes: generación (uno o varios por cosecha) con código y QR, entrada de inventario automática, cambio de estado con historial, etiqueta imprimible
- ✅ Trazabilidad: consulta por código/URL del QR con línea de tiempo cronológica
- ✅ Pruebas: autenticación, permisos, productores, cosechas, lotes (incluida concurrencia), trazabilidad, dashboard

## Fase 4 — Gestión agrícola ⬜

- ⬜ Servicio de movimientos: salida (con destino), transferencia entre bodegas, ajuste con motivo (sólo admin)
  - transacción + `UPDATE inventario … WHERE cantidad >= $n`, bloqueo en orden por bodega
  - actualización automática de estado del lote (parcialmente distribuido / distribuido)
- ⬜ Pantallas: existencias por bodega/lote, historial de movimientos, registrar salida/transferencia
- ⬜ Niveles mínimos por bodega y cultivo + alertas de existencia baja
- ⬜ Revisiones de calidad (resultado, defectos, observaciones) + historial por lote
- ⬜ Mermas: registro que genera movimiento `merma` en la misma transacción; reportes por productor, cultivo, lote, bodega y periodo
- ⬜ Lector de QR con cámara en la web (`BarcodeDetector` / biblioteca ligera)
- ⬜ Pruebas: movimientos concurrentes sin existencias negativas, mermas, transferencias

## Fase 5 — Gestión de trabajadores ⬜

- ⬜ Jornaleros: CRUD, activación, historial laboral
- ⬜ Actividades y tarifas versionadas (jornada / destajo)
- ⬜ Jornadas: registro con cálculo de importe y copia de tarifa; consulta por trabajador y periodo
- ⬜ Pagos: cálculo de pendientes, registro con detalle (índice único evita pagar dos veces una jornada), anulación con motivo
- ⬜ Pruebas: cálculo de pagos, pagos duplicados, anulación

## Fase 6 — Reportes ⬜

- ⬜ Reportes: cosechas por fecha/productor, producción por cultivo, inventario por bodega, entradas/salidas, historial de lotes, mermas, jornadas, pagos pendientes/realizados
- ⬜ Exportación PDF (`pdfkit`) y Excel (`exceljs`) generada en el servidor

## Fase 7 — Aplicación móvil ⬜

- ⬜ `apps/mobile` con Expo + TypeScript, reutilizando `packages/shared`
- ⬜ Login (token de refresco en `expo-secure-store`)
- ⬜ Registro de cosechas y jornadas, consulta de lotes, escaneo QR (`expo-camera`)
- ⬜ Cola offline en SQLite + `POST /api/sync` idempotente (ver diseño en `docs/sincronizacion-offline.md`)
- ⬜ Indicadores de conexión y sincronización, reintentos, pantalla de conflictos
- ⬜ Pruebas de sincronización (duplicados, conflictos, reintentos)

## Fase 8 — Pruebas y optimización ⬜

- ⬜ Pruebas de seguridad (OWASP básicas), carga con datos voluminosos, `EXPLAIN` de consultas del panel
- ⬜ Lint (ESLint) y CI en GitHub Actions (typecheck + pruebas)

## Fase 9 — Implementación ⬜

- ⬜ Verificar `docker compose` en un servidor real, HTTPS con proxy inverso
- ⬜ Respaldos programados y prueba de restauración
- ⬜ Manual de usuario y capacitación por rol

## Pendientes conocidos

- La gráfica «Movimientos de inventario» muestra número de registros (no cantidades) porque las unidades no son convertibles entre sí.
- La línea de tiempo usa la abreviatura de unidad en singular (p. ej. «120 caja»).

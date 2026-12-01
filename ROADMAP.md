# ROADMAP de SIGA

Leyenda: ✅ terminado y verificado · 🟡 parcial · ⬜ pendiente

## Estado actual (2026-11-30)

**Fases 1 a 6 terminadas.** Funcionan productores, cosechas, lotes con QR, trazabilidad,
inventario completo (salidas, transferencias, ajustes, mínimos), calidad, mermas, jornaleros,
tarifas versionadas, jornadas, pagos y, desde la fase 6, 10 reportes con filtros y exportación a
PDF y Excel. 71 pruebas automatizadas pasan (`npm test`) sobre PostgreSQL embebido (PGlite) con
todas las migraciones.

**Pendiente de verificar:** el entorno Docker (`docker compose up`) no se ha podido probar en la
máquina de desarrollo porque no tiene Docker instalado. La lectura de QR con cámara se probó sólo
a nivel de compilación: falta probarla con una cámara real (requiere HTTPS o localhost).

**Siguiente paso:** Fase 7 — aplicación móvil con Expo (registro de cosechas y jornadas,
escaneo QR, trabajo sin conexión y sincronización).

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

## Fase 4 — Gestión agrícola ✅

- ✅ Movimientos: salida (con destino), transferencia entre bodegas, ajuste con motivo (sólo administrador)
  - transacción con bloqueo del lote + `UPDATE inventario … WHERE cantidad >= $n`: nunca hay existencias negativas
  - estado automático del lote: parcialmente distribuido / distribuido
  - idempotencia por `clientId` en todos los movimientos
- ✅ Pantalla de inventario: resumen por bodega y cultivo, existencias por lote, historial de movimientos con filtros
- ✅ Niveles mínimos por bodega, cultivo y unidad + alertas de existencia baja
- ✅ Control de calidad: resultado, defectos, observaciones; «rechazado» retiene el lote y «aprobado» libera uno en revisión
- ✅ Mermas: descuentan inventario con un movimiento `merma` en la misma transacción; reportes por productor, cultivo, lote, bodega, mes y motivo
- ✅ Operaciones desde el detalle del lote (botones grandes) o buscando el lote por código/QR
- 🟡 Lector de QR con cámara (detector nativo del navegador o jsQR): compila y se integra, **sin probar con cámara real**
- ✅ Pruebas: salidas (incluidas concurrentes), transferencias, ajustes, mínimos, mermas, calidad, permisos

## Fase 5 — Gestión de trabajadores ✅

- ✅ Jornaleros: alta, edición, activación, historial laboral, resumen de pendiente y pagado
- ✅ Actividades (por jornada o a destajo) y tarifas versionadas: nunca se sobrescriben, se cierra la vigencia anterior; tarifa por cultivo con prioridad sobre la general
- ✅ Jornadas: importe calculado en la BD con la tarifa vigente en la fecha (redondeo a centavos), copia de la tarifa aplicada, vista previa del importe en el formulario, aviso de posibles duplicados, anulación con motivo, idempotencia por `clientId`
- ✅ Pagos: pendientes por jornalero, selección de jornadas, comprobante imprimible con firmas; una jornada sólo puede estar en un pago vigente (bloqueo + índice único parcial); anulación que devuelve las jornadas a pendientes. Sin operaciones bancarias
- ✅ Migración 005: motivo de anulación de jornadas, una sola tarifa abierta por actividad y cultivo
- ✅ Pruebas: cálculo de importes, versionado de tarifas, pagos simultáneos, pagos cruzados, anulaciones, permisos

## Fase 6 — Reportes ✅

- ✅ 10 reportes: cosechas por fecha, cosechas por productor, producción por cultivo, inventario por bodega, entradas y salidas, historial de lotes, mermas y pérdidas, jornadas laborales, pagos pendientes y pagos realizados
- ✅ Filtros por periodo, cultivo, productor, bodega y jornalero (cada reporte muestra sólo los que aplican); consultas parametrizadas
- ✅ Totales calculados en el servidor y separados por unidad de medida (no se suman kg con cajas)
- ✅ Vista previa en pantalla (500 filas) y exportación completa (hasta 10,000 filas) a PDF (`pdfkit` 0.20) y Excel (`exceljs`), con encabezado, filtros aplicados, autor, fecha y numeración de páginas
- ✅ Cada exportación queda registrada en la bitácora
- ✅ Corrección de seguridad/usabilidad encontrada al probar: renovar la sesión desde dos pestañas a la vez se confundía con robo de token y cerraba todas las sesiones. Ahora una renovación repetida dentro de 30 s de una rotación normal se acepta; fuera de esa ventana sigue tratándose como robo (migración 006)
- ✅ Pruebas: catálogo, permisos, filtros, totales, PDF y Excel válidos para los 10 reportes, renovaciones simultáneas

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

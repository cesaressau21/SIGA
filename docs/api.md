# API REST de SIGA

- Base: `/api`. Formato JSON (UTF-8). Fechas de negocio `AAAA-MM-DD`; marcas de tiempo ISO-8601.
- Autenticación: encabezado `Authorization: Bearer <accessToken>` (vigencia 15 min).
- Errores: `{"error": {"code": "CODIGO", "message": "Texto para el usuario", "details": [...]}}`.

| Código HTTP | Significado |
| --- | --- |
| 400 `SOLICITUD_INVALIDA` | Validación fallida; `details` lista `{campo, mensaje}` |
| 401 `NO_AUTENTICADO` | Sin sesión o token vencido |
| 403 `SIN_PERMISO` | El rol no tiene permiso para la operación |
| 404 `NO_ENCONTRADO` | Registro inexistente |
| 409 | Conflicto de negocio (`CANTIDAD_EXCEDE_COSECHA`, `DUPLICADO`, `ESTADO_FINAL`, …) |
| 423 `CUENTA_BLOQUEADA` | 5 intentos fallidos: bloqueo de 15 minutos |

Listados paginados: `?page=1&pageSize=20` → `{data, total, page, pageSize}`.

## Autenticación

| Método | Ruta | Descripción |
| --- | --- | --- |
| POST | `/auth/login` | `{email, password}` → `{accessToken, usuario}` + cookie `siga_rt` (httpOnly). Con encabezado `X-Client-Type: mobile` el `refreshToken` viaja en el cuerpo. |
| POST | `/auth/refresh` | Renueva la sesión (cookie o `{refreshToken}`); rota el token. |
| POST | `/auth/logout` | Revoca la sesión actual. |
| GET | `/auth/me` | Usuario actual. |
| POST | `/auth/password` | `{actual, nueva}`; cierra todas las sesiones. |

## Módulos (fases 2-4)

| Método | Ruta | Permiso | Descripción |
| --- | --- | --- | --- |
| GET | `/health` | — | Estado de la API y la base de datos |
| GET | `/dashboard?desde&hasta&cultivoId&productorId` | dashboard:ver | Indicadores y series para gráficas |
| GET/POST | `/usuarios` | usuarios | Listar (`q`) / crear |
| PATCH | `/usuarios/:id` | usuarios:editar | Nombre, correo, rol, activo, contraseña |
| GET | `/auditoria` | auditoria:ver | Bitácora |
| GET/POST | `/productores` | productores | Listar (`q`, `activo`, `cultivoId`) / crear (con `cultivos[]`) |
| GET/PATCH | `/productores/:id` | productores | Detalle con producción acumulada / editar |
| PATCH | `/productores/:id/estado` | productores:editar | `{activo}` |
| GET | `/productores/:id/cosechas` | cosechas:ver | Historial de cosechas |
| GET/POST | `/cultivos` | cultivos | Catálogo (`activo`) / crear |
| PATCH | `/cultivos/:id` | cultivos:editar | Editar / activar-desactivar |
| GET/POST | `/bodegas` | bodegas | Con número de lotes y existencias por unidad |
| GET/PATCH | `/bodegas/:id` | bodegas | Detalle / editar (no se desactiva con existencias) |
| GET | `/cosechas?q&productorId&cultivoId&desde&hasta` | cosechas:ver | Listado |
| POST | `/cosechas` | cosechas:crear | Registrar; `lotes[]` opcional (requiere lotes:crear); `clientId` para idempotencia |
| GET/PATCH | `/cosechas/:id` | cosechas | Detalle con lotes / editar fecha, cantidad, observaciones |
| GET | `/lotes?q&estado&bodegaId&cultivoId&productorId&cosechaId` | lotes:ver | Listado con existencia disponible |
| POST | `/lotes` | lotes:crear | `{cosechaId, bodegaId, cantidad, ubicacion?, clientId?}` |
| GET | `/lotes/:id` | lotes:ver | Detalle |
| GET | `/lotes/:id/trazabilidad` | lotes:ver | Lote + línea de tiempo |
| GET | `/lotes/codigo/:codigo` | lotes:ver | Igual que el anterior, por código `LOT-AAAA-000000` (contenido del QR) |
| PATCH | `/lotes/:id/estado` | lotes:editar | `{estado, motivo}` (estados manuales) |
| GET | `/inventario/resumen?soloBajos` | inventario:ver | Existencia por bodega, cultivo y unidad contra el nivel mínimo |
| GET | `/inventario/existencias?q&bodegaId&cultivoId` | inventario:ver | Existencia por lote y bodega |
| GET | `/inventario/movimientos?tipo&loteId&bodegaId&desde&hasta` | inventario:ver | Historial de movimientos |
| POST | `/inventario/salidas` | inventario:crear | `{loteId, bodegaId, cantidad, destino, motivo?, clientId?}` |
| POST | `/inventario/transferencias` | inventario:crear | `{loteId, bodegaOrigenId, bodegaDestinoId, cantidad, motivo?, clientId?}` |
| POST | `/inventario/ajustes` | inventario:eliminar (admin) | `{loteId, bodegaId, sentido, cantidad, motivo}`; `sentido` = `aumento` o `disminucion` |
| PUT | `/inventario/minimos` | inventario:editar | `{bodegaId, cultivoId, unidad, cantidadMinima}` (`null` elimina) |
| GET/POST | `/calidad` | calidad | Inspecciones (`loteId`, `resultado`, `desde`, `hasta`) / registrar |
| GET/POST | `/mermas` | mermas | Historial con filtros / registrar (descuenta inventario) |
| GET | `/mermas/resumen?agrupar=…` | mermas:ver | Pérdidas por `productor`, `cultivo`, `lote`, `bodega`, `periodo` o `motivo`, separadas por unidad |

| GET/POST | `/jornaleros` | jornaleros | Listar (`q`, `activo`) / crear |
| GET/PATCH | `/jornaleros/:id` | jornaleros | Detalle con resumen de jornadas y pagos / editar |
| PATCH | `/jornaleros/:id/estado` | jornaleros:editar | `{activo}` |
| GET | `/actividades` | jornadas:ver | Actividades con tarifas vigentes |
| POST/PATCH | `/actividades`, `/actividades/:id` | pagos:editar | `{nombre, tipoPago: jornada\|destajo, unidadTrabajo}` |
| GET | `/tarifas?actividadId` | jornadas:ver | Historial de tarifas |
| GET | `/tarifas/vigente?actividadId&cultivoId&fecha` | jornadas:ver | Tarifa que se aplicaría |
| POST | `/tarifas` | pagos:editar | `{actividadId, cultivoId?, monto, vigenteDesde}`; cierra la anterior |
| GET | `/jornadas?jornaleroId&actividadId&estado&desde&hasta` | jornadas:ver | Listado + `resumen {jornadas, importe}` |
| POST | `/jornadas` | jornadas:crear | `{jornaleroId, fecha, actividadId, cultivoId?, horaInicio?, horaFin?, cantidadTrabajo?, observaciones?, clientId?}` |
| POST | `/jornadas/:id/anular` | jornadas:editar | `{motivo}` (sólo pendientes) |
| GET | `/pagos/pendientes?hasta` | pagos:ver | Importe pendiente por jornalero |
| GET/POST | `/pagos` | pagos | Historial / registrar `{jornaleroId, jornadaIds[], metodo, fechaPago, notas?}` |
| GET | `/pagos/:id` | pagos:ver | Comprobante con detalle de jornadas |
| POST | `/pagos/:id/anular` | pagos:editar | `{motivo}`; las jornadas vuelven a pendientes |

Errores de personal: `409 SIN_TARIFA`, `409 TARIFA_SOLAPADA`, `409 JORNADA_NO_PENDIENTE`, `409 PAGO_ANULADO`.

## Reportes (fase 6)

| Método | Ruta | Permiso | Descripción |
| --- | --- | --- | --- |
| GET | `/reportes` | reportes:ver | Catálogo: id, título, grupo, filtros admitidos y columnas |
| GET | `/reportes/:id?desde&hasta&cultivoId&productorId&bodegaId&jornaleroId&formato` | reportes:ver | `formato=json` (vista previa: 500 filas + `totalFilas`), `pdf` o `xlsx` (descarga completa, hasta 10,000 filas) |

Identificadores: `cosechas`, `cosechas-productor`, `produccion-cultivo`, `inventario-bodega`,
`movimientos`, `lotes`, `mermas`, `jornadas`, `pagos-pendientes`, `pagos`. Cada reporte ignora los
filtros que no admite. Las exportaciones se registran en la bitácora (`accion = exportar`).

## Sesiones

`POST /auth/refresh` rota el token. Si el mismo token se presenta de nuevo dentro de 30 s de su
rotación (por ejemplo, dos pestañas renovando a la vez), se acepta y se entrega otra sesión. Fuera de
esa ventana, o si el token pertenece a una sesión cerrada, se trata como posible robo: se cierran
todas las sesiones del usuario y se registra `refresh_reutilizado` en la bitácora.

Errores de negocio de inventario: `409 EXISTENCIA_INSUFICIENTE` (incluye `details.disponible`) y
`409 LOTE_NO_DISPONIBLE` (lote retenido, en revisión, distribuido o dado de baja según la operación).

Los esquemas de validación de cada cuerpo están en
[`packages/shared/src/esquemas.ts`](../packages/shared/src/esquemas.ts) y son los mismos que usa la web.

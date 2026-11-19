# Funcionamiento sin conexión (diseño)

> Estado: **diseño aprobado, implementación en Fase 7**. El backend ya incorpora la base
> necesaria: columnas `client_id uuid UNIQUE` en cosechas, lotes, movimientos, revisiones,
> mermas y jornadas, y la creación de cosechas ya es idempotente.

## Principios

1. **El servidor es la fuente de verdad.** El móvil nunca modifica existencias localmente de
   forma definitiva; sólo propone operaciones.
2. **Toda operación creada sin conexión tiene un UUID v4 (`clientId`) generado en el
   dispositivo.** Reenviarla N veces produce un único registro.
3. **Nada se pierde en silencio.** Una operación sólo sale de la cola cuando el servidor la
   confirma (`aplicada`) o la rechaza con un motivo (`conflicto`), que se muestra al usuario.

## Cola local (SQLite en el dispositivo)

| Campo | Descripción |
| --- | --- |
| `client_id` | UUID v4 de la operación |
| `tipo` | `cosecha.crear`, `jornada.crear`, `calidad.crear`, `merma.crear` |
| `payload` | JSON validado con el mismo esquema zod de `packages/shared` |
| `estado` | `pendiente` → `enviando` → `aplicada` \| `conflicto` \| `error` (reintentable) |
| `intentos`, `ultimo_error`, `creado_en` | control de reintentos |

## Protocolo

1. Al recuperar conexión (NetInfo) o cada 60 s con conexión: descargar catálogos modificados
   desde el último `updated_at` (productores, cultivos, bodegas, lotes activos, actividades).
2. Enviar la cola en orden de creación: `POST /api/sync` con hasta 50 operaciones.
3. El servidor procesa **cada operación en su propia transacción** y devuelve un resultado por
   operación: `aplicada` (con el registro), `duplicada` (ya existía: se trata como aplicada) o
   `conflicto` (con código y mensaje).
4. Errores de red/5xx: reintento con espera exponencial (5 s, 15 s, 45 s… máx. 15 min).

## Reglas de conflicto

| Situación | Resolución |
| --- | --- |
| Mismo `clientId` reenviado | Se devuelve el registro existente (idempotencia). |
| Merma/salida mayor a la existencia actual | `conflicto: EXISTENCIA_INSUFICIENTE`; el encargado ajusta la cantidad y reenvía con un nuevo `clientId`. |
| Productor/cultivo desactivado mientras el móvil estaba offline | Se **acepta** si la fecha del evento es anterior a la desactivación; si no, `conflicto`. |
| Lote dado de baja o distribuido | `conflicto: LOTE_NO_DISPONIBLE`. |
| Jornada duplicada (mismo jornalero, fecha y actividad) | Se acepta, pero se marca para revisión antes del pago. |
| Usuario sin permiso / sesión expirada | La cola se pausa hasta volver a iniciar sesión; no se descarta. |

## Seguridad

- El token de refresco se guarda en `expo-secure-store`.
- La cola local no contiene contraseñas ni datos de pago.

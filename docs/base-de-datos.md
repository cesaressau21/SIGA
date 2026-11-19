# Esquema relacional (PostgreSQL)

Las migraciones viven en [`database/migrations`](../database/migrations) y se aplican en orden
numérico. El runner registra cada archivo en `schema_migrations` con su hash SHA-256 y se
niega a continuar si una migración ya aplicada fue modificada.

## Diagrama de entidades

```mermaid
erDiagram
  usuarios ||--o{ sesiones : "inicia"
  usuarios ||--o{ auditoria : "genera"
  productores ||--o{ productor_cultivos : produce
  cultivos ||--o{ productor_cultivos : ""
  productores ||--o{ cosechas : tiene
  cultivos ||--o{ cosechas : ""
  cosechas ||--o{ lotes : genera
  lotes ||--o{ lote_estados : "historial de estado"
  lotes ||--o{ inventario : "existencia por bodega"
  bodegas ||--o{ inventario : almacena
  lotes ||--o{ movimientos_inventario : ""
  bodegas ||--o{ movimientos_inventario : "origen / destino"
  lotes ||--o{ revisiones_calidad : ""
  lotes ||--o{ mermas : ""
  mermas ||--|| movimientos_inventario : "descuenta mediante"
  bodegas ||--o{ niveles_minimos : ""
  cultivos ||--o{ niveles_minimos : ""
  jornaleros ||--o{ jornadas : realiza
  actividades ||--o{ jornadas : ""
  actividades ||--o{ tarifas : ""
  jornaleros ||--o{ pagos : recibe
  pagos ||--o{ pago_detalle : ""
  jornadas ||--o{ pago_detalle : "pagada en"
```

## Tablas

| Tabla | Propósito | Reglas clave |
| --- | --- | --- |
| `usuarios` | Cuentas y rol | email único (sin distinguir mayúsculas), `rol` con CHECK, bloqueo por intentos fallidos |
| `sesiones` | Tokens de refresco | sólo se guarda el hash SHA-256; revocables |
| `auditoria` | Bitácora de acciones importantes | `detalle` en JSONB |
| `productores` | Agricultores asociados | código `PRD-00001` automático, CURP único |
| `cultivos` | Catálogo (Mango, Chile, Jitomate…) | nombre único, unidad predeterminada |
| `productor_cultivos` | Qué produce cada productor | PK compuesta |
| `cosechas` | Registro de recolección | código `COS-AAAA-000001`, `cantidad > 0`, `client_id` único para offline |
| `bodegas` | Almacenes | nombre único |
| `lotes` | Unidad trazable con QR | código `LOT-AAAA-000001`, hereda unidad de la cosecha, estado con CHECK |
| `lote_estados` | Historial de cambios de estado | inmutable |
| `inventario` | Existencia actual por (lote, bodega) | `cantidad >= 0`; sólo la modifican los movimientos |
| `movimientos_inventario` | Libro de entradas, salidas, transferencias, mermas y ajustes | inmutable (trigger), CHECK de coherencia origen/destino según tipo |
| `revisiones_calidad` | Inspecciones de lote | resultado con CHECK, lista de defectos |
| `mermas` | Pérdidas | enlazada 1:1 a su movimiento de tipo `merma`; inmutable |
| `niveles_minimos` | Alertas de existencia baja por bodega y cultivo | |
| `jornaleros` | Trabajadores agrícolas | código `JOR-00001` |
| `actividades` | Catálogo de labores | pago por `jornada` o `destajo` |
| `tarifas` | Montos con vigencia | nunca se sobrescriben |
| `jornadas` | Trabajo realizado | guarda copia de la tarifa aplicada y el importe |
| `pagos` / `pago_detalle` | Registro de pagos (sin operaciones bancarias) | índice único parcial: una jornada sólo en un pago vigente |

## Integridad

- Todas las FK usan `ON DELETE RESTRICT` (salvo datos dependientes puros, p. ej. sesiones),
  por lo que no pueden quedar registros huérfanos. Los catálogos se **desactivan**, no se borran.
- Cantidades en `numeric(14,3)`, dinero en `numeric(12,2)` (nunca `float`).
- Fechas de negocio en `date`; marcas de tiempo en `timestamptz`.
- Los códigos legibles salen de secuencias: únicos incluso con inserciones concurrentes.
- Cantidad disponible de un lote = `SUM(inventario.cantidad)` del lote (no se duplica en `lotes`).

-- SIGA · 002 · Control de calidad, mermas y niveles mínimos de inventario.

CREATE TABLE revisiones_calidad (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      uuid UNIQUE,
  lote_id        uuid NOT NULL REFERENCES lotes (id) ON DELETE RESTRICT,
  fecha          timestamptz NOT NULL DEFAULT now(),
  responsable_id uuid NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  resultado      varchar(30) NOT NULL
                 CHECK (resultado IN ('aprobado', 'aprobado_con_observaciones', 'rechazado')),
  defectos       text[] NOT NULL DEFAULT '{}',
  observaciones  text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX revisiones_lote_idx ON revisiones_calidad (lote_id, fecha);

CREATE TABLE mermas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      uuid UNIQUE,
  lote_id        uuid NOT NULL REFERENCES lotes (id) ON DELETE RESTRICT,
  bodega_id      uuid NOT NULL REFERENCES bodegas (id) ON DELETE RESTRICT,
  cantidad       numeric(14, 3) NOT NULL CHECK (cantidad > 0),
  motivo         varchar(30) NOT NULL
                 CHECK (motivo IN ('producto_danado', 'descomposicion', 'almacenamiento',
                                   'transporte', 'calidad', 'otro')),
  fecha          date NOT NULL,
  observaciones  text,
  responsable_id uuid NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  -- Cada merma descuenta inventario mediante exactamente un movimiento de tipo 'merma'.
  movimiento_id  bigint NOT NULL UNIQUE REFERENCES movimientos_inventario (id) ON DELETE RESTRICT,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mermas_lote_idx ON mermas (lote_id);
CREATE INDEX mermas_fecha_idx ON mermas (fecha DESC);
CREATE INDEX mermas_bodega_idx ON mermas (bodega_id);

CREATE TRIGGER mermas_inmutables BEFORE UPDATE OR DELETE ON mermas
  FOR EACH ROW EXECUTE FUNCTION bloquear_cambios();

CREATE TABLE niveles_minimos (
  bodega_id        uuid NOT NULL REFERENCES bodegas (id) ON DELETE CASCADE,
  cultivo_id       uuid NOT NULL REFERENCES cultivos (id) ON DELETE CASCADE,
  unidad           unidad_medida NOT NULL,
  cantidad_minima  numeric(14, 3) NOT NULL CHECK (cantidad_minima >= 0),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bodega_id, cultivo_id, unidad)
);

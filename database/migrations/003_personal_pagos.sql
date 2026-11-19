-- SIGA · 003 · Jornaleros, actividades, tarifas, jornadas y pagos.

CREATE SEQUENCE jornalero_codigo_seq;
CREATE TABLE jornaleros (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo      varchar(20) NOT NULL UNIQUE
              DEFAULT ('JOR-' || lpad(nextval('jornalero_codigo_seq')::text, 5, '0')),
  nombre      varchar(120) NOT NULL,
  apellidos   varchar(160),
  curp        varchar(18) UNIQUE,
  telefono    varchar(20),
  direccion   text,
  comunidad   varchar(120),
  notas       text,
  activo      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jornaleros_nombre_idx ON jornaleros (lower(nombre), lower(apellidos));
CREATE TRIGGER jornaleros_updated BEFORE UPDATE ON jornaleros
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE actividades (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre         varchar(100) NOT NULL,
  tipo_pago      varchar(10) NOT NULL CHECK (tipo_pago IN ('jornada', 'destajo')),
  unidad_trabajo varchar(30),             -- requerido para destajo: caja, kg, surco…
  activo         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (tipo_pago = 'jornada' OR unidad_trabajo IS NOT NULL)
);
CREATE UNIQUE INDEX actividades_nombre_uq ON actividades (lower(nombre));
CREATE TRIGGER actividades_updated BEFORE UPDATE ON actividades
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Tarifas versionadas: nunca se sobrescriben, se cierra la vigencia y se crea otra.
CREATE TABLE tarifas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actividad_id   uuid NOT NULL REFERENCES actividades (id) ON DELETE RESTRICT,
  cultivo_id     uuid REFERENCES cultivos (id) ON DELETE RESTRICT,
  monto          numeric(12, 2) NOT NULL CHECK (monto > 0),
  vigente_desde  date NOT NULL,
  vigente_hasta  date,
  creado_por     uuid NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde)
);
CREATE INDEX tarifas_actividad_idx ON tarifas (actividad_id, cultivo_id, vigente_desde DESC);

CREATE TABLE jornadas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        uuid UNIQUE,
  jornalero_id     uuid NOT NULL REFERENCES jornaleros (id) ON DELETE RESTRICT,
  fecha            date NOT NULL,
  hora_inicio      time,
  hora_fin         time,
  actividad_id     uuid NOT NULL REFERENCES actividades (id) ON DELETE RESTRICT,
  cultivo_id       uuid REFERENCES cultivos (id) ON DELETE RESTRICT,
  cantidad_trabajo numeric(12, 3) CHECK (cantidad_trabajo IS NULL OR cantidad_trabajo > 0),
  tarifa_id        uuid REFERENCES tarifas (id) ON DELETE RESTRICT,
  tarifa_aplicada  numeric(12, 2) NOT NULL CHECK (tarifa_aplicada >= 0), -- copia histórica
  importe          numeric(12, 2) NOT NULL CHECK (importe >= 0),
  estado           varchar(10) NOT NULL DEFAULT 'pendiente'
                   CHECK (estado IN ('pendiente', 'pagada', 'anulada')),
  observaciones    text,
  registrado_por   uuid NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (hora_inicio IS NULL OR hora_fin IS NULL OR hora_fin > hora_inicio)
);
CREATE INDEX jornadas_jornalero_idx ON jornadas (jornalero_id, fecha DESC);
CREATE INDEX jornadas_fecha_idx ON jornadas (fecha DESC);
CREATE INDEX jornadas_pendientes_idx ON jornadas (jornalero_id) WHERE estado = 'pendiente';
CREATE TRIGGER jornadas_updated BEFORE UPDATE ON jornadas
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE SEQUENCE pago_folio_seq;
CREATE TABLE pagos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  folio          varchar(24) NOT NULL UNIQUE
                 DEFAULT ('PAG-' || to_char(now(), 'YYYY') || '-' ||
                          lpad(nextval('pago_folio_seq')::text, 6, '0')),
  jornalero_id   uuid NOT NULL REFERENCES jornaleros (id) ON DELETE RESTRICT,
  periodo_inicio date NOT NULL,
  periodo_fin    date NOT NULL,
  total          numeric(12, 2) NOT NULL CHECK (total > 0),
  metodo         varchar(20) NOT NULL CHECK (metodo IN ('efectivo', 'transferencia', 'otro')),
  fecha_pago     date NOT NULL,
  estado         varchar(10) NOT NULL DEFAULT 'registrado'
                 CHECK (estado IN ('registrado', 'anulado')),
  motivo_anulacion text,
  notas          text,
  registrado_por uuid NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (periodo_fin >= periodo_inicio),
  CHECK (estado <> 'anulado' OR motivo_anulacion IS NOT NULL)
);
CREATE INDEX pagos_jornalero_idx ON pagos (jornalero_id, fecha_pago DESC);
CREATE TRIGGER pagos_updated BEFORE UPDATE ON pagos
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE pago_detalle (
  pago_id    uuid NOT NULL REFERENCES pagos (id) ON DELETE RESTRICT,
  jornada_id uuid NOT NULL REFERENCES jornadas (id) ON DELETE RESTRICT,
  importe    numeric(12, 2) NOT NULL CHECK (importe >= 0),
  vigente    boolean NOT NULL DEFAULT true,  -- false cuando el pago se anula
  PRIMARY KEY (pago_id, jornada_id)
);
-- Una jornada sólo puede estar en un pago vigente: evita pagos duplicados.
CREATE UNIQUE INDEX pago_detalle_jornada_vigente_uq ON pago_detalle (jornada_id) WHERE vigente;

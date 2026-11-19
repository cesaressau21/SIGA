-- SIGA · 001 · Núcleo: usuarios, sesiones, auditoría, productores, cultivos,
-- cosechas, bodegas, lotes, inventario y movimientos.

CREATE DOMAIN unidad_medida AS varchar(10)
  CHECK (VALUE IN ('kg', 'ton', 'caja', 'arpilla', 'pieza'));

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ───────────────────────── Usuarios y seguridad ─────────────────────────
CREATE TABLE usuarios (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre            varchar(120) NOT NULL,
  email             varchar(160) NOT NULL,
  password_hash     text NOT NULL,
  rol               varchar(20) NOT NULL
                    CHECK (rol IN ('administrador', 'encargado', 'trabajador', 'consulta')),
  activo            boolean NOT NULL DEFAULT true,
  intentos_fallidos integer NOT NULL DEFAULT 0,
  bloqueado_hasta   timestamptz,
  ultimo_acceso     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX usuarios_email_uq ON usuarios (lower(email));
CREATE TRIGGER usuarios_updated BEFORE UPDATE ON usuarios
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE sesiones (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id  uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  token_hash  char(64) NOT NULL UNIQUE,
  expira_en   timestamptz NOT NULL,
  revocada_en timestamptz,
  user_agent  text,
  ip          varchar(64),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sesiones_usuario_idx ON sesiones (usuario_id);

CREATE TABLE auditoria (
  id          bigserial PRIMARY KEY,
  usuario_id  uuid REFERENCES usuarios (id) ON DELETE SET NULL,
  accion      varchar(60) NOT NULL,
  entidad     varchar(60) NOT NULL,
  entidad_id  text,
  detalle     jsonb,
  ip          varchar(64),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_fecha_idx ON auditoria (created_at DESC);
CREATE INDEX auditoria_entidad_idx ON auditoria (entidad, entidad_id);

-- ───────────────────────── Productores y cultivos ─────────────────────────
CREATE SEQUENCE productor_codigo_seq;
CREATE TABLE productores (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo      varchar(20) NOT NULL UNIQUE
              DEFAULT ('PRD-' || lpad(nextval('productor_codigo_seq')::text, 5, '0')),
  nombre      varchar(120) NOT NULL,
  apellidos   varchar(160),
  curp        varchar(18) UNIQUE,
  telefono    varchar(20),
  email       varchar(160),
  direccion   text,
  comunidad   varchar(120),
  notas       text,
  activo      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX productores_nombre_idx ON productores (lower(nombre), lower(apellidos));
CREATE INDEX productores_activo_idx ON productores (activo);
CREATE TRIGGER productores_updated BEFORE UPDATE ON productores
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE cultivos (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre                varchar(80) NOT NULL,
  unidad_predeterminada unidad_medida NOT NULL DEFAULT 'kg',
  descripcion           text,
  activo                boolean NOT NULL DEFAULT true,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cultivos_nombre_uq ON cultivos (lower(nombre));
CREATE TRIGGER cultivos_updated BEFORE UPDATE ON cultivos
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE productor_cultivos (
  productor_id  uuid NOT NULL REFERENCES productores (id) ON DELETE CASCADE,
  cultivo_id    uuid NOT NULL REFERENCES cultivos (id) ON DELETE RESTRICT,
  superficie_ha numeric(10, 2) CHECK (superficie_ha IS NULL OR superficie_ha >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (productor_id, cultivo_id)
);
CREATE INDEX productor_cultivos_cultivo_idx ON productor_cultivos (cultivo_id);

-- ───────────────────────── Cosechas ─────────────────────────
CREATE SEQUENCE cosecha_codigo_seq;
CREATE TABLE cosechas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo         varchar(24) NOT NULL UNIQUE
                 DEFAULT ('COS-' || to_char(now(), 'YYYY') || '-' ||
                          lpad(nextval('cosecha_codigo_seq')::text, 6, '0')),
  client_id      uuid UNIQUE,              -- idempotencia (registros creados sin conexión)
  productor_id   uuid NOT NULL REFERENCES productores (id) ON DELETE RESTRICT,
  cultivo_id     uuid NOT NULL REFERENCES cultivos (id) ON DELETE RESTRICT,
  fecha          date NOT NULL,
  cantidad       numeric(14, 3) NOT NULL CHECK (cantidad > 0),
  unidad         unidad_medida NOT NULL,
  observaciones  text,
  registrado_por uuid NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cosechas_fecha_idx ON cosechas (fecha DESC);
CREATE INDEX cosechas_productor_idx ON cosechas (productor_id, fecha DESC);
CREATE INDEX cosechas_cultivo_idx ON cosechas (cultivo_id, fecha DESC);
CREATE TRIGGER cosechas_updated BEFORE UPDATE ON cosechas
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ───────────────────────── Bodegas ─────────────────────────
CREATE TABLE bodegas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      varchar(100) NOT NULL,
  ubicacion   text,
  descripcion text,
  capacidad   numeric(14, 3) CHECK (capacidad IS NULL OR capacidad > 0),
  activo      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX bodegas_nombre_uq ON bodegas (lower(nombre));
CREATE TRIGGER bodegas_updated BEFORE UPDATE ON bodegas
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ───────────────────────── Lotes ─────────────────────────
CREATE SEQUENCE lote_codigo_seq;
CREATE TABLE lotes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo           varchar(24) NOT NULL UNIQUE
                   DEFAULT ('LOT-' || to_char(now(), 'YYYY') || '-' ||
                            lpad(nextval('lote_codigo_seq')::text, 6, '0')),
  client_id        uuid UNIQUE,
  cosecha_id       uuid NOT NULL REFERENCES cosechas (id) ON DELETE RESTRICT,
  cantidad_inicial numeric(14, 3) NOT NULL CHECK (cantidad_inicial > 0),
  unidad           unidad_medida NOT NULL,
  estado           varchar(30) NOT NULL DEFAULT 'en_almacenamiento'
                   CHECK (estado IN ('recien_cosechado', 'en_almacenamiento', 'en_revision',
                                     'disponible', 'parcialmente_distribuido', 'distribuido',
                                     'retenido', 'dado_de_baja')),
  ubicacion        varchar(120),           -- posición dentro de la bodega (pasillo, rack…)
  creado_por       uuid NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lotes_cosecha_idx ON lotes (cosecha_id);
CREATE INDEX lotes_estado_idx ON lotes (estado);
CREATE INDEX lotes_creado_idx ON lotes (created_at DESC);
CREATE TRIGGER lotes_updated BEFORE UPDATE ON lotes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE lote_estados (
  id              bigserial PRIMARY KEY,
  lote_id         uuid NOT NULL REFERENCES lotes (id) ON DELETE RESTRICT,
  estado_anterior varchar(30),
  estado_nuevo    varchar(30) NOT NULL,
  motivo          text,
  usuario_id      uuid NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lote_estados_lote_idx ON lote_estados (lote_id, created_at);

-- ───────────────────────── Inventario ─────────────────────────
-- Existencia actual por lote y bodega. SÓLO se modifica mediante movimientos.
CREATE TABLE inventario (
  lote_id    uuid NOT NULL REFERENCES lotes (id) ON DELETE RESTRICT,
  bodega_id  uuid NOT NULL REFERENCES bodegas (id) ON DELETE RESTRICT,
  cantidad   numeric(14, 3) NOT NULL CHECK (cantidad >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (lote_id, bodega_id)
);
CREATE INDEX inventario_bodega_idx ON inventario (bodega_id);
CREATE TRIGGER inventario_updated BEFORE UPDATE ON inventario
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE movimientos_inventario (
  id                bigserial PRIMARY KEY,
  client_id         uuid UNIQUE,
  tipo              varchar(20) NOT NULL
                    CHECK (tipo IN ('entrada', 'salida', 'transferencia', 'merma', 'ajuste')),
  lote_id           uuid NOT NULL REFERENCES lotes (id) ON DELETE RESTRICT,
  bodega_origen_id  uuid REFERENCES bodegas (id) ON DELETE RESTRICT,
  bodega_destino_id uuid REFERENCES bodegas (id) ON DELETE RESTRICT,
  cantidad          numeric(14, 3) NOT NULL CHECK (cantidad > 0),
  destino           text,                  -- destino externo de una salida (cliente, mercado…)
  motivo            text,
  usuario_id        uuid NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  fecha             timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT movimiento_bodegas_ck CHECK (
    (tipo = 'entrada' AND bodega_origen_id IS NULL AND bodega_destino_id IS NOT NULL) OR
    (tipo IN ('salida', 'merma') AND bodega_origen_id IS NOT NULL AND bodega_destino_id IS NULL) OR
    (tipo = 'transferencia' AND bodega_origen_id IS NOT NULL AND bodega_destino_id IS NOT NULL
       AND bodega_origen_id <> bodega_destino_id) OR
    (tipo = 'ajuste' AND (bodega_origen_id IS NULL) <> (bodega_destino_id IS NULL))
  ),
  CONSTRAINT movimiento_ajuste_motivo_ck CHECK (tipo <> 'ajuste' OR motivo IS NOT NULL)
);
CREATE INDEX movimientos_lote_idx ON movimientos_inventario (lote_id, fecha);
CREATE INDEX movimientos_fecha_idx ON movimientos_inventario (fecha DESC);
CREATE INDEX movimientos_origen_idx ON movimientos_inventario (bodega_origen_id);
CREATE INDEX movimientos_destino_idx ON movimientos_inventario (bodega_destino_id);

-- Los movimientos son un libro contable: no se editan ni se borran.
CREATE OR REPLACE FUNCTION bloquear_cambios() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Los registros de % son inmutables', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER movimientos_inmutables BEFORE UPDATE OR DELETE ON movimientos_inventario
  FOR EACH ROW EXECUTE FUNCTION bloquear_cambios();
CREATE TRIGGER lote_estados_inmutables BEFORE UPDATE OR DELETE ON lote_estados
  FOR EACH ROW EXECUTE FUNCTION bloquear_cambios();

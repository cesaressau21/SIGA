-- SIGA · 005 · Reglas adicionales para jornadas, tarifas y pagos.

-- Las jornadas anuladas conservan el motivo (nunca se borran).
ALTER TABLE jornadas ADD COLUMN motivo_anulacion text;
ALTER TABLE jornadas ADD CONSTRAINT jornadas_anulacion_ck
  CHECK (estado <> 'anulada' OR motivo_anulacion IS NOT NULL);

-- Sólo puede haber una tarifa abierta (sin fecha de fin) por actividad y cultivo.
-- El cultivo NULL (tarifa general) se trata como un valor más.
CREATE UNIQUE INDEX tarifas_abierta_uq
  ON tarifas (actividad_id, COALESCE(cultivo_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE vigente_hasta IS NULL;

-- Búsqueda de posibles jornadas duplicadas (mismo jornalero, día y actividad).
CREATE INDEX jornadas_duplicado_idx ON jornadas (jornalero_id, fecha, actividad_id);

CREATE INDEX pago_detalle_pago_idx ON pago_detalle (pago_id);

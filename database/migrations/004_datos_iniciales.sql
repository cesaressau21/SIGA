-- SIGA · 004 · Catálogos iniciales requeridos en todos los entornos.

INSERT INTO cultivos (nombre, unidad_predeterminada, descripcion) VALUES
  ('Mango', 'caja', 'Cultivo inicial'),
  ('Chile', 'kg', 'Cultivo inicial'),
  ('Jitomate', 'caja', 'Cultivo inicial')
ON CONFLICT DO NOTHING;

INSERT INTO actividades (nombre, tipo_pago, unidad_trabajo) VALUES
  ('Jornada general', 'jornada', NULL),
  ('Corte de mango', 'destajo', 'caja'),
  ('Corte de chile', 'destajo', 'kg'),
  ('Corte de jitomate', 'destajo', 'caja'),
  ('Limpieza y deshierbe', 'jornada', NULL),
  ('Empaque', 'destajo', 'caja')
ON CONFLICT DO NOTHING;

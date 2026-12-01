-- SIGA · 006 · Motivo de revocación de sesiones.
-- Permite distinguir una rotación normal (renovación de token) de un cierre de sesión o una
-- revocación forzada, para tolerar renovaciones simultáneas desde varias pestañas sin
-- confundirlas con el robo de un token.

ALTER TABLE sesiones ADD COLUMN motivo_revocacion varchar(20)
  CHECK (motivo_revocacion IN ('rotacion', 'logout', 'reutilizacion', 'credenciales'));
ALTER TABLE sesiones ADD COLUMN reemplazada_por uuid REFERENCES sesiones (id) ON DELETE SET NULL;

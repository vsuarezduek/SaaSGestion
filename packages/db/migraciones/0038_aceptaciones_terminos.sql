-- 0038 · Registro de la aceptación de los términos y condiciones del servicio (D-067). Aditiva.
-- Libro de solo agregar: cada aceptación es una fila con la versión aceptada, quién, cuándo y el hash de la IP
-- (nunca la IP). Es la constancia de que el comercio aceptó los términos al crear su prueba (y, más adelante,
-- cada versión nueva o el plan pago). No se actualiza ni se borra: la aplicación solo puede leer e insertar.
CREATE TABLE aceptaciones_terminos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  usuario_id  uuid REFERENCES usuarios(id),
  version     text NOT NULL CHECK (version ~ '^\d{4}-\d{2}-\d{2}$'),
  ip_hash     text NOT NULL CHECK (length(ip_hash) BETWEEN 16 AND 128),
  aceptado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX aceptaciones_terminos_tenant ON aceptaciones_terminos (tenant_id, aceptado_en);

ALTER TABLE aceptaciones_terminos ENABLE ROW LEVEL SECURITY;
ALTER TABLE aceptaciones_terminos FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON aceptaciones_terminos USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT ON aceptaciones_terminos TO app_user;

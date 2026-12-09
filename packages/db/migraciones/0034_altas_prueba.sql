-- 0034 · Alta de comercios con prueba gratuita desde la página principal (D-060). Aditiva.
-- Cada alta pública deja un registro con el hash de la IP (nunca la IP), para limitar cuántos comercios
-- se crean por IP y por día. La tabla tiene tenant_id y RLS como las demás; el conteo entre comercios
-- solo se hace con la función SECURITY DEFINER de abajo, que devuelve un número y nada más.
CREATE TABLE altas_prueba (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id),
  ip_hash   text NOT NULL CHECK (length(ip_hash) BETWEEN 16 AND 128),
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX altas_prueba_ip ON altas_prueba (ip_hash, creado_en);
CREATE INDEX altas_prueba_fecha ON altas_prueba (creado_en);

ALTER TABLE altas_prueba ENABLE ROW LEVEL SECURITY;
ALTER TABLE altas_prueba FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON altas_prueba USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT ON altas_prueba TO app_user;

-- Altas de las últimas p_horas: de esa IP (p_ip_hash) o de todas (p_ip_hash NULL).
CREATE FUNCTION app.altas_prueba_recientes(p_ip_hash text, p_horas int)
RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT count(*)::int FROM altas_prueba
    WHERE creado_en > now() - make_interval(hours => p_horas)
      AND (p_ip_hash IS NULL OR ip_hash = p_ip_hash) $$;
REVOKE ALL ON FUNCTION app.altas_prueba_recientes(text, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.altas_prueba_recientes(text, int) TO app_user;

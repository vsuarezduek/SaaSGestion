-- 0035 · Conexión de cada comercio con ARCA para facturar desde el gestor (D-063). Aditiva.
-- El comercio delega en ARCA el servicio «Facturación electrónica» al CUIT de SaaS Gestión y crea un punto de venta
-- para web services; acá se guarda qué CUIT y qué punto de venta usar y el resultado de la última verificación.
-- No guarda certificados ni claves del comercio: con la delegación no hacen falta.
CREATE TABLE arca_conexion (
  tenant_id       uuid PRIMARY KEY REFERENCES tenants(id),
  cuit            text NOT NULL CHECK (cuit ~ '^\d{11}$'),
  punto_venta     int  NOT NULL CHECK (punto_venta BETWEEN 1 AND 99998),
  estado          text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'conectado', 'error')),
  ambiente        text CHECK (ambiente IN ('homologacion', 'produccion')),
  detalle         text CHECK (length(detalle) <= 1000),
  ultimos         jsonb,
  verificado_en   timestamptz,
  actualizado_por uuid REFERENCES usuarios(id),
  actualizado_en  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE arca_conexion ENABLE ROW LEVEL SECURITY;
ALTER TABLE arca_conexion FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON arca_conexion USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT, UPDATE ON arca_conexion TO app_user;

-- Ticket de acceso de SaaS Gestión al WSAA: es de la plataforma (uno por ambiente y servicio, compartido por todos los
-- comercios) porque ARCA no entrega otro mientras haya uno vigente. Va cifrado por la aplicación (ARCA_CIFRADO).
-- La aplicación no ve la tabla: solo la usa con las dos funciones de abajo.
CREATE TABLE arca_tickets (
  ambiente  text NOT NULL CHECK (ambiente IN ('homologacion', 'produccion')),
  servicio  text NOT NULL CHECK (servicio ~ '^[a-z0-9_]{2,40}$'),
  cifrado   text NOT NULL CHECK (length(cifrado) BETWEEN 20 AND 20000),
  vence_en  timestamptz NOT NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ambiente, servicio)
);
-- RLS activo y sin políticas: nadie fuera del dueño (que corre las funciones) puede leerla ni escribirla.
-- No se fuerza para el dueño, así las funciones SECURITY DEFINER la usan.
ALTER TABLE arca_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arca_tickets FROM PUBLIC;

CREATE FUNCTION app.arca_ticket_leer(p_ambiente text, p_servicio text)
RETURNS TABLE (cifrado text, vence_en timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT t.cifrado, t.vence_en FROM arca_tickets t
    WHERE t.ambiente = p_ambiente AND t.servicio = p_servicio AND t.vence_en > now() + interval '5 minutes' $$;

CREATE FUNCTION app.arca_ticket_guardar(p_ambiente text, p_servicio text, p_cifrado text, p_vence timestamptz)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ INSERT INTO arca_tickets (ambiente, servicio, cifrado, vence_en) VALUES (p_ambiente, p_servicio, p_cifrado, p_vence)
   ON CONFLICT (ambiente, servicio) DO UPDATE SET cifrado = EXCLUDED.cifrado, vence_en = EXCLUDED.vence_en, creado_en = now() $$;

REVOKE ALL ON FUNCTION app.arca_ticket_leer(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.arca_ticket_guardar(text, text, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.arca_ticket_leer(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION app.arca_ticket_guardar(text, text, text, timestamptz) TO app_user;

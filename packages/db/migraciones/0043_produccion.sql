-- 0043 · Lista de producción del Inicio (D-077). Aditiva.
-- Qué productos elaborados (con receta) hay que producir. La lista se arma sola (bajo el mínimo y lo que piden los pedidos
-- pendientes y no alcanza con el stock); acá se guarda solo lo que pone la gente: el orden (prioridad, ↑↓) y lo agregado
-- a mano (cantidad_manual). No toca stock: producir se registra con la elaboración de siempre.
CREATE TABLE produccion_lista (
  tenant_id        uuid NOT NULL REFERENCES tenants(id),
  producto_id      uuid NOT NULL,
  prioridad        integer,
  cantidad_manual  numeric(14,3) CHECK (cantidad_manual IS NULL OR cantidad_manual > 0),
  actualizado_en   timestamptz NOT NULL DEFAULT now(),
  actualizado_por  uuid,
  PRIMARY KEY (tenant_id, producto_id),
  FOREIGN KEY (tenant_id, producto_id) REFERENCES productos (tenant_id, id)
);

ALTER TABLE produccion_lista ENABLE ROW LEVEL SECURITY;
ALTER TABLE produccion_lista FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON produccion_lista USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON produccion_lista TO app_user;

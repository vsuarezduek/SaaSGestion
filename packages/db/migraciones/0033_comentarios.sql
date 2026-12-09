-- 0033 · Comentarios en clientes y proveedores (D-055). Aditiva.
-- Notas libres sobre una persona, con fecha y usuario. Se editan y se eliminan, pero no se pierden:
-- editar guarda quién y cuándo, y eliminar los oculta (marca eliminado_en). No tocan dinero ni stock.
CREATE TABLE persona_comentarios (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  cliente_id    uuid,
  proveedor_id  uuid,
  texto         text NOT NULL CHECK (length(texto) BETWEEN 1 AND 1000),
  usuario_id    uuid,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  editado_en    timestamptz,
  editado_por   uuid,
  eliminado_en  timestamptz,
  eliminado_por uuid,
  CHECK ((cliente_id IS NULL) <> (proveedor_id IS NULL)),
  FOREIGN KEY (tenant_id, cliente_id) REFERENCES clientes (tenant_id, id),
  FOREIGN KEY (tenant_id, proveedor_id) REFERENCES proveedores (tenant_id, id)
);
CREATE INDEX ON persona_comentarios (tenant_id, cliente_id, creado_en DESC) WHERE cliente_id IS NOT NULL;
CREATE INDEX ON persona_comentarios (tenant_id, proveedor_id, creado_en DESC) WHERE proveedor_id IS NOT NULL;

ALTER TABLE persona_comentarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE persona_comentarios FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON persona_comentarios USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT, UPDATE ON persona_comentarios TO app_user;

-- 0036 · Comprobantes electrónicos de ARCA (D-064). Aditiva: la venta no cambia; su comprobante fiscal vive acá.
-- Antes de llamar a ARCA se guarda el pedido como 'pendiente' con su número: si algo se corta, el próximo intento consulta ese
-- número en ARCA antes de pedir otro, así una venta nunca queda facturada dos veces.
-- Un comprobante emitido no se modifica ni se borra; uno pendiente solo pasa a emitido o rechazado.
CREATE TABLE comprobantes_arca (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  venta_id      uuid NOT NULL,
  ambiente      text NOT NULL CHECK (ambiente IN ('homologacion', 'produccion')),
  cuit          text NOT NULL CHECK (cuit ~ '^\d{11}$'),
  punto_venta   int  NOT NULL CHECK (punto_venta BETWEEN 1 AND 99998),
  tipo          int  NOT NULL CHECK (tipo IN (1, 3, 6, 8, 11, 13)),
  numero        int  NOT NULL CHECK (numero > 0),
  fecha         text NOT NULL CHECK (fecha ~ '^\d{8}$'),
  estado        text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'emitido', 'rechazado')),
  doc_tipo      int  NOT NULL,
  doc_nro       text NOT NULL CHECK (doc_nro ~ '^\d{1,11}$'),
  condicion_receptor int NOT NULL,
  total         numeric(14,2) NOT NULL CHECK (total >= 0),
  neto          numeric(14,2) NOT NULL CHECK (neto >= 0),
  iva           numeric(14,2) NOT NULL CHECK (iva >= 0),
  alicuotas     jsonb NOT NULL DEFAULT '[]',
  asociado_id   uuid,                              -- nota de crédito: la factura electrónica que corrige
  cae           text CHECK (cae ~ '^\d{14}$'),
  cae_vence     text CHECK (cae_vence ~ '^\d{8}$'),
  detalle       text CHECK (length(detalle) <= 2000), -- observaciones o motivo de rechazo de ARCA
  usuario_id    uuid REFERENCES usuarios(id),
  creado_en     timestamptz NOT NULL DEFAULT now(),
  resuelto_en   timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, venta_id) REFERENCES ventas (tenant_id, id),
  FOREIGN KEY (tenant_id, asociado_id) REFERENCES comprobantes_arca (tenant_id, id),
  CHECK (estado <> 'emitido' OR (cae IS NOT NULL AND cae_vence IS NOT NULL))
);
-- El número es único en ARCA (salvo los rechazados, que no lo consumen).
CREATE UNIQUE INDEX comprobantes_arca_numero ON comprobantes_arca (tenant_id, ambiente, cuit, punto_venta, tipo, numero) WHERE estado <> 'rechazado';
-- Una venta tiene a lo sumo un comprobante vigente (pendiente o emitido) por ambiente.
CREATE UNIQUE INDEX comprobantes_arca_venta ON comprobantes_arca (tenant_id, venta_id, ambiente) WHERE estado <> 'rechazado';
CREATE INDEX comprobantes_arca_pendientes ON comprobantes_arca (tenant_id, creado_en) WHERE estado = 'pendiente';

ALTER TABLE comprobantes_arca ENABLE ROW LEVEL SECURITY;
ALTER TABLE comprobantes_arca FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON comprobantes_arca USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT, UPDATE ON comprobantes_arca TO app_user;

CREATE FUNCTION app.proteger_comprobante_arca() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Un comprobante de ARCA % no se modifica', OLD.estado USING ERRCODE = '23001';
  END IF;
  IF NEW.estado = 'pendiente'
     OR (NEW.id, NEW.tenant_id, NEW.venta_id, NEW.ambiente, NEW.cuit, NEW.punto_venta, NEW.tipo, NEW.numero, NEW.fecha, NEW.doc_tipo, NEW.doc_nro,
         NEW.condicion_receptor, NEW.total, NEW.neto, NEW.iva, NEW.alicuotas, NEW.asociado_id, NEW.usuario_id, NEW.creado_en)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.venta_id, OLD.ambiente, OLD.cuit, OLD.punto_venta, OLD.tipo, OLD.numero, OLD.fecha, OLD.doc_tipo, OLD.doc_nro,
         OLD.condicion_receptor, OLD.total, OLD.neto, OLD.iva, OLD.alicuotas, OLD.asociado_id, OLD.usuario_id, OLD.creado_en) THEN
    RAISE EXCEPTION 'Un comprobante pendiente solo pasa a emitido o rechazado' USING ERRCODE = '23001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER proteger_comprobante_arca BEFORE UPDATE ON comprobantes_arca FOR EACH ROW EXECUTE FUNCTION app.proteger_comprobante_arca();
CREATE FUNCTION app.no_borrar_comprobante_arca() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Los comprobantes de ARCA no se borran' USING ERRCODE = '23001'; END $$;
CREATE TRIGGER no_borrar_comprobante_arca BEFORE DELETE ON comprobantes_arca FOR EACH ROW EXECUTE FUNCTION app.no_borrar_comprobante_arca();

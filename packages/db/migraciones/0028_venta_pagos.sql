-- 0028 · Pagos de una venta (D-046): una venta puede cobrarse con 2 medios de pago, cada uno con su caja, su importe y su comisión.
-- Aditiva. Una fila por pago; las ventas y notas de crédito que se cobraron (o devolvieron) por caja ya existentes pasan con una sola fila.
-- ventas.medio_pago_id / caja_id siguen siendo el primer pago y ventas.comision la suma de las comisiones, para que todo lo que ya las lee siga igual.
-- Es parte del libro: solo se agrega (como la venta, se corrige anulando y emitiendo otra).
CREATE TABLE venta_pagos (
  id             bigserial PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  venta_id       uuid NOT NULL,
  orden          smallint NOT NULL CHECK (orden IN (1, 2)),
  medio_pago_id  uuid NOT NULL,
  caja_id        uuid NOT NULL,
  importe        numeric(14,2) NOT NULL CHECK (importe >= 0),
  comision       numeric(14,2) NOT NULL DEFAULT 0 CHECK (comision >= 0),
  UNIQUE (tenant_id, venta_id, orden),
  FOREIGN KEY (tenant_id, venta_id) REFERENCES ventas (tenant_id, id),
  FOREIGN KEY (tenant_id, medio_pago_id) REFERENCES medios_pago (tenant_id, id),
  FOREIGN KEY (tenant_id, caja_id) REFERENCES cajas (tenant_id, id)
);
CREATE INDEX ON venta_pagos (tenant_id, caja_id);
CREATE INDEX ON venta_pagos (tenant_id, medio_pago_id);

-- Lo existente: un pago por venta cobrada por caja (antes de activar la seguridad por comercio, que exige el comercio de la sesión).
INSERT INTO venta_pagos (tenant_id, venta_id, orden, medio_pago_id, caja_id, importe, comision)
SELECT v.tenant_id, v.id, 1, v.medio_pago_id, v.caja_id, v.total, v.comision
  FROM ventas v
 WHERE v.estado <> 'abierta' AND NOT v.en_cuenta_corriente AND v.medio_pago_id IS NOT NULL AND v.caja_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM venta_pagos p WHERE p.tenant_id = v.tenant_id AND p.venta_id = v.id);

CREATE TRIGGER venta_pagos_solo_agregar BEFORE UPDATE OR DELETE ON venta_pagos FOR EACH ROW EXECUTE FUNCTION app.solo_agregar();
CREATE TRIGGER venta_pagos_no_truncar BEFORE TRUNCATE ON venta_pagos FOR EACH STATEMENT EXECUTE FUNCTION app.solo_agregar();

ALTER TABLE venta_pagos ENABLE ROW LEVEL SECURITY;
ALTER TABLE venta_pagos FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON venta_pagos USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT ON venta_pagos TO app_user;
GRANT USAGE ON SEQUENCE venta_pagos_id_seq TO app_user;

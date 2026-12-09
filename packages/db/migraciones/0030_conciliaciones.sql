-- 0030 · Conciliación de cajas digitales (D-048). Aditiva.
-- Una caja digital (Mercadopago, una billetera, el posnet) junta cobros que la app o el banco acredita después, ya con sus descuentos.
-- Conciliar = tildar los movimientos que la app liquidó, cargar lo que de verdad acreditó (neto) y, si difiere de lo esperado,
-- registrar la diferencia con su motivo. Si la caja tiene destino, el neto pasa a esa caja (como un traspaso).
-- Todo queda en el libro de caja con movimientos nuevos; deshacer una conciliación los revierte. Un movimiento conciliado no se anula.
ALTER TABLE cajas
  ADD COLUMN conciliar_destino_id uuid,
  ADD COLUMN conciliar_frecuencia text CHECK (conciliar_frecuencia IS NULL OR conciliar_frecuencia IN ('diaria', 'semanal', 'quincenal', 'mensual')),
  ADD FOREIGN KEY (tenant_id, conciliar_destino_id) REFERENCES cajas (tenant_id, id),
  ADD CONSTRAINT conciliar_otra_caja CHECK (conciliar_destino_id IS NULL OR conciliar_destino_id <> id);

CREATE TABLE conciliaciones (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  numero        int NOT NULL,
  caja_id       uuid NOT NULL,
  destino_id    uuid,
  fecha         timestamptz NOT NULL DEFAULT now(),
  esperado      numeric(14,2) NOT NULL,                 -- suma de los movimientos tildados
  neto          numeric(14,2) NOT NULL,                 -- lo que la app o el banco acreditó de verdad
  diferencia    numeric(14,2) NOT NULL,                 -- neto − esperado
  motivo        text CHECK (motivo IS NULL OR length(motivo) <= 200),
  saldo_app     numeric(14,2),                          -- el saldo que muestra la app (informativo)
  nota          text CHECK (nota IS NULL OR length(nota) <= 500),
  usuario_id    uuid,
  estado        text NOT NULL DEFAULT 'vigente' CHECK (estado IN ('vigente', 'deshecha')),
  deshecha_en   timestamptz,
  deshecha_por  uuid,
  motivo_deshacer text CHECK (motivo_deshacer IS NULL OR length(motivo_deshacer) <= 200),
  creado_en     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, numero),
  FOREIGN KEY (tenant_id, caja_id) REFERENCES cajas (tenant_id, id),
  FOREIGN KEY (tenant_id, destino_id) REFERENCES cajas (tenant_id, id),
  CHECK (diferencia = neto - esperado),
  CHECK (diferencia = 0 OR motivo IS NOT NULL),
  CHECK ((estado = 'deshecha') = (deshecha_en IS NOT NULL))
);
CREATE INDEX ON conciliaciones (tenant_id, caja_id, fecha DESC);

-- Qué movimientos se conciliaron. Solo se agrega; al deshacer la conciliación, sus movimientos vuelven a quedar pendientes.
CREATE TABLE conciliacion_movimientos (
  tenant_id        uuid NOT NULL REFERENCES tenants(id),
  conciliacion_id  uuid NOT NULL,
  movimiento_id    bigint NOT NULL,
  PRIMARY KEY (tenant_id, conciliacion_id, movimiento_id),
  FOREIGN KEY (tenant_id, conciliacion_id) REFERENCES conciliaciones (tenant_id, id),
  FOREIGN KEY (tenant_id, movimiento_id) REFERENCES caja_movimientos (tenant_id, id)
);
CREATE INDEX ON conciliacion_movimientos (tenant_id, movimiento_id);

-- Los movimientos que genera la conciliación (diferencia, salida a la caja destino y entrada en ella).
ALTER TABLE caja_movimientos DROP CONSTRAINT caja_movimientos_tipo_check;
ALTER TABLE caja_movimientos ADD CONSTRAINT caja_movimientos_tipo_check CHECK (tipo IN ('ingreso','egreso','transferencia_salida','transferencia_entrada',
  'apertura_diferencia','cierre_diferencia','traspaso_salida','traspaso_entrada','reversion','cobro_venta','comision_venta','cobro_recibo','comision_recibo',
  'devolucion_venta','devolucion_pago','pago_compra','impuesto_compra','pago_orden','impuesto_orden',
  'conciliacion_diferencia','conciliacion_salida','conciliacion_entrada')) NOT VALID;
ALTER TABLE caja_movimientos VALIDATE CONSTRAINT caja_movimientos_tipo_check;
ALTER TABLE caja_movimientos ADD COLUMN conciliacion_id uuid, ADD FOREIGN KEY (tenant_id, conciliacion_id) REFERENCES conciliaciones (tenant_id, id);

-- Una conciliación solo cambia para deshacerse (con quién, cuándo y por qué); nunca se borra.
CREATE FUNCTION app.proteger_conciliacion() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Las conciliaciones no se borran: se deshacen' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.estado = 'deshecha' OR NEW.estado <> 'deshecha'
     OR (NEW.numero, NEW.caja_id, NEW.destino_id, NEW.fecha, NEW.esperado, NEW.neto, NEW.diferencia, NEW.motivo, NEW.saldo_app)
        IS DISTINCT FROM (OLD.numero, OLD.caja_id, OLD.destino_id, OLD.fecha, OLD.esperado, OLD.neto, OLD.diferencia, OLD.motivo, OLD.saldo_app) THEN
    RAISE EXCEPTION 'Una conciliación solo se puede deshacer' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER conciliaciones_proteger BEFORE UPDATE OR DELETE ON conciliaciones FOR EACH ROW EXECUTE FUNCTION app.proteger_conciliacion();
CREATE TRIGGER conciliacion_movimientos_solo_agregar BEFORE UPDATE OR DELETE ON conciliacion_movimientos FOR EACH ROW EXECUTE FUNCTION app.solo_agregar();
CREATE TRIGGER conciliacion_movimientos_no_truncar BEFORE TRUNCATE ON conciliacion_movimientos FOR EACH STATEMENT EXECUTE FUNCTION app.solo_agregar();

-- Segunda barrera: un movimiento que está en una conciliación vigente no se revierte (anular la venta, el recibo o el movimiento).
-- Primero hay que deshacer la conciliación. Las reversiones de la propia conciliación (al deshacerla) sí pasan.
CREATE FUNCTION app.no_revertir_conciliado() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN
  IF NEW.revierte_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM conciliacion_movimientos cm JOIN conciliaciones k ON k.tenant_id = cm.tenant_id AND k.id = cm.conciliacion_id
        WHERE cm.tenant_id = NEW.tenant_id AND cm.movimiento_id = NEW.revierte_id AND k.estado = 'vigente') THEN
    RAISE EXCEPTION 'Ese movimiento de caja ya está conciliado: deshacé la conciliación primero' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER caja_movimientos_no_revertir_conciliado BEFORE INSERT ON caja_movimientos FOR EACH ROW EXECUTE FUNCTION app.no_revertir_conciliado();

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['conciliaciones', 'conciliacion_movimientos'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_propio ON %I USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON conciliaciones TO app_user;
GRANT SELECT, INSERT ON conciliacion_movimientos TO app_user;

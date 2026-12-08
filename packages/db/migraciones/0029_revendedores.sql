-- 0029 · Revendedores (D-047). Aditiva: columnas nuevas con valor por defecto y un tipo más de movimiento de cuenta corriente.
-- Un revendedor es un proveedor marcado como tal, con su % de comisión. La venta guarda el revendedor y el % con que se vendió.
-- La comisión se acredita en la cuenta corriente del revendedor (lo que le debemos), atada a la venta, como movimiento
-- 'comision_revendedor'. Nunca se edita: si cambia lo que corresponde (se cobra una parte, una nota de crédito, se anula),
-- se agrega la diferencia o se revierte. Cómo se calcula es configuración del comercio (empresa).
ALTER TABLE proveedores
  ADD COLUMN es_revendedor boolean NOT NULL DEFAULT false,
  ADD COLUMN comision_revendedor_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (comision_revendedor_pct >= 0 AND comision_revendedor_pct <= 100);

-- La venta congela las reglas con que se vendió (el % y la configuración del comercio en ese momento): si después se cambia
-- la configuración, las ventas anteriores siguen calculándose como se acordó.
ALTER TABLE ventas
  ADD COLUMN revendedor_id uuid,
  ADD COLUMN revendedor_pct numeric(5,2) CHECK (revendedor_pct IS NULL OR (revendedor_pct >= 0 AND revendedor_pct <= 100)),
  ADD COLUMN revendedor_base text CHECK (revendedor_base IS NULL OR revendedor_base IN ('sin_iva', 'con_iva')),
  ADD COLUMN revendedor_acredita text CHECK (revendedor_acredita IS NULL OR revendedor_acredita IN ('cobro', 'venta')),
  ADD FOREIGN KEY (tenant_id, revendedor_id) REFERENCES proveedores (tenant_id, id),
  ADD CONSTRAINT revendedor_completo CHECK (
    (revendedor_id IS NULL AND revendedor_pct IS NULL AND revendedor_base IS NULL AND revendedor_acredita IS NULL)
    OR (revendedor_id IS NOT NULL AND revendedor_pct IS NOT NULL AND revendedor_base IS NOT NULL AND revendedor_acredita IS NOT NULL));
CREATE INDEX ON ventas (tenant_id, revendedor_id) WHERE revendedor_id IS NOT NULL;

-- base: sobre el total sin IVA o con IVA. acredita: al cargar la venta o a medida que se cobra (ventas en cuenta corriente).
ALTER TABLE empresa
  ADD COLUMN revendedor_base text NOT NULL DEFAULT 'sin_iva' CHECK (revendedor_base IN ('sin_iva', 'con_iva')),
  ADD COLUMN revendedor_acredita text NOT NULL DEFAULT 'cobro' CHECK (revendedor_acredita IN ('cobro', 'venta'));

ALTER TABLE cuenta_corriente_movimientos DROP CONSTRAINT cuenta_corriente_movimientos_tipo_check;
ALTER TABLE cuenta_corriente_movimientos ADD CONSTRAINT cuenta_corriente_movimientos_tipo_check
  CHECK (tipo IN ('saldo_inicial','ajuste','reversion','venta','recibo','nota_credito','devolucion_pago','compra','orden_pago','nota_credito_compra','comision_revendedor')) NOT VALID;
ALTER TABLE cuenta_corriente_movimientos VALIDATE CONSTRAINT cuenta_corriente_movimientos_tipo_check;
CREATE INDEX ON cuenta_corriente_movimientos (tenant_id, venta_id) WHERE venta_id IS NOT NULL;

-- La venta cerrada sigue sin poder cambiar nada más que su anulación; ahora también protege el revendedor, su % y sus reglas.
CREATE OR REPLACE FUNCTION app.proteger_venta() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Las ventas no se borran: se anulan' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.estado = 'anulada' THEN
    RAISE EXCEPTION 'Una venta anulada no se modifica' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.estado = 'cerrada' THEN
    IF NEW.estado <> 'anulada' OR NEW.anulada_en IS NULL
       OR (NEW.total, NEW.subtotal, NEW.cliente_id, NEW.numero, NEW.comision, NEW.caja_id, NEW.en_cuenta_corriente, NEW.revendedor_id, NEW.revendedor_pct, NEW.revendedor_base, NEW.revendedor_acredita)
          IS DISTINCT FROM (OLD.total, OLD.subtotal, OLD.cliente_id, OLD.numero, OLD.comision, OLD.caja_id, OLD.en_cuenta_corriente, OLD.revendedor_id, OLD.revendedor_pct, OLD.revendedor_base, OLD.revendedor_acredita) THEN
      RAISE EXCEPTION 'Una venta cerrada solo se puede anular' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

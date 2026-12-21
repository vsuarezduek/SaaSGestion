-- 0046 · Crédito por mercadería a retirar (D-093). Aditiva: una columna con valor por defecto y un tipo más de movimiento de cuenta corriente.
-- El cliente paga por adelantado (p. ej. con link de pago) y pide la factura con un concepto («Almuerzo»); la mercadería la retira después.
-- La venta se cobra en caja como siempre y, además, deja en la cuenta corriente del cliente un movimiento 'credito_a_retirar' por el total
-- (negativo = saldo a favor). Cuando retira, se hace una venta en cuenta corriente que consume ese saldo. Nada se edita: anular o hacer la
-- nota de crédito genera los movimientos inversos, como en el resto de los libros.
-- `a_retirar` marca esa venta (y la nota de crédito que la devuelve): las estadísticas no la cuentan como venta, porque la venta se cuenta
-- cuando sale la mercadería (así no se duplica).
ALTER TABLE ventas ADD COLUMN a_retirar boolean NOT NULL DEFAULT false;

ALTER TABLE cuenta_corriente_movimientos DROP CONSTRAINT cuenta_corriente_movimientos_tipo_check;
ALTER TABLE cuenta_corriente_movimientos ADD CONSTRAINT cuenta_corriente_movimientos_tipo_check
  CHECK (tipo IN ('saldo_inicial','ajuste','reversion','venta','recibo','nota_credito','devolucion_pago','compra','orden_pago','nota_credito_compra','comision_revendedor','credito_a_retirar')) NOT VALID;
ALTER TABLE cuenta_corriente_movimientos VALIDATE CONSTRAINT cuenta_corriente_movimientos_tipo_check;

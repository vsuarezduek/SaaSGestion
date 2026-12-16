-- 0045 · Recargo en ventas y compras (D-091, OK del dueño: «como descuento negativo»).
-- Cuando el total final supera al subtotal, la diferencia se guarda como descuento negativo. El porcentaje guardado es
-- el equivalente (negativo en un recargo), entre −999,99 y 100. No cambia ningún importe ya guardado.
ALTER TABLE ventas DROP CONSTRAINT ventas_descuento_total_check;
ALTER TABLE ventas DROP CONSTRAINT ventas_descuento_pct_check;
ALTER TABLE ventas ADD CONSTRAINT ventas_descuento_pct_check CHECK (descuento_pct >= -999.99 AND descuento_pct <= 100);
ALTER TABLE compras DROP CONSTRAINT compras_descuento_total_check;
ALTER TABLE compras DROP CONSTRAINT compras_descuento_pct_check;
ALTER TABLE compras ADD CONSTRAINT compras_descuento_pct_check CHECK (descuento_pct >= -999.99 AND descuento_pct <= 100);

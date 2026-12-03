-- 0027 · Factura C para los comercios que no discriminan IVA (monotributo o exento), D-043. Aditiva: amplía la lista de
-- comprobantes de venta permitidos; no cambia ningún importe ni ninguna fila. Se cambia la restricción en dos pasos
-- (NOT VALID + VALIDATE) para no bloquear la tabla mientras se revisan las filas existentes, que ya cumplen.
ALTER TABLE ventas DROP CONSTRAINT ventas_comprobante_check;
ALTER TABLE ventas ADD CONSTRAINT ventas_comprobante_check
  CHECK (comprobante IN ('remito','factura_a','factura_b','factura_c','sin_comprobante','nota_credito')) NOT VALID;
ALTER TABLE ventas VALIDATE CONSTRAINT ventas_comprobante_check;

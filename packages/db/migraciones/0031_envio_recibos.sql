-- 0031 · Envío por mail del recibo de pago (D-052). Aditiva: el registro de envíos acepta también recibos.
-- Solo amplía los valores permitidos; no cambia datos existentes.
ALTER TABLE correo_envios DROP CONSTRAINT correo_envios_tipo_check;
ALTER TABLE correo_envios ADD CONSTRAINT correo_envios_tipo_check CHECK (tipo IN ('venta', 'compra', 'recibo'));

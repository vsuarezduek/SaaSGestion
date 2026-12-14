-- 0040 · IVA como costo (D-074). Aditiva.
-- Un comercio que no toma el IVA de sus compras como crédito fiscal lo suma al costo del producto (compras con factura A o B)
-- y no lo vuelve a sumar al calcular el precio. Por defecto queda como hasta ahora (IVA encima del precio).
-- iva_en_costo_desde marca cuándo se activó: el ajuste único de costos se hace una sola vez, al activarlo.
ALTER TABLE empresa ADD COLUMN iva_en_costo boolean NOT NULL DEFAULT false;
ALTER TABLE empresa ADD COLUMN iva_en_costo_desde timestamptz;

-- 0041 · Clientes que permiten cargar un revendedor en sus ventas (D-075). Aditiva.
-- Arranca en «no» para todos: en la venta, el botón «+ Revendedor» aparece solo para los clientes tildados.
ALTER TABLE clientes ADD COLUMN permite_revendedor boolean NOT NULL DEFAULT false;

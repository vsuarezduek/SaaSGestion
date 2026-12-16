-- 0044 · Quitar un producto del «Pedido de mercadería pendiente» (D-088). Aditiva.
-- Guarda el stock que tenía al quitarlo: no vuelve a aparecer por estar bajo el mínimo hasta que el stock baje de ahí
-- o se lo vuelva a marcar para pedir. Una compra del producto lo limpia.
ALTER TABLE productos ADD COLUMN pedir_descartado_stock numeric(14,3);

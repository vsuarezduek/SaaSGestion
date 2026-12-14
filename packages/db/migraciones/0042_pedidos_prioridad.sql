-- 0042 · Prioridad de los pedidos de clientes (D-076). Aditiva.
-- El orden en que se muestran (y se preparan) los pedidos del Inicio; se cambia con ↑↓. Menor = antes.
-- Los pedidos pendientes que ya existen toman el orden que tenían (entrega más próxima, después los más viejos); los nuevos van al final.
ALTER TABLE ventas_abiertas ADD COLUMN prioridad integer;
UPDATE ventas_abiertas v SET prioridad = o.n
  FROM (SELECT id, row_number() OVER (PARTITION BY tenant_id ORDER BY entrega NULLS LAST, creado_en) AS n
          FROM ventas_abiertas WHERE es_pedido AND estado = 'abierta' AND prioridad IS NULL) o
 WHERE v.id = o.id;

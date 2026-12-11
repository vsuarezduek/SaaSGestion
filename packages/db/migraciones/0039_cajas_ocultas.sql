-- 0039 · Cajas archivadas que se sacan de la lista (D-072). Aditiva.
-- Una caja archivada se puede «eliminar» desde Ajustes → Cajas: deja de mostrarse para siempre, pero no se borra,
-- porque su libro de movimientos es de solo agregar. oculta_en marca cuándo se sacó de la lista.
ALTER TABLE cajas ADD COLUMN oculta_en timestamptz;
ALTER TABLE cajas ADD CONSTRAINT caja_oculta_archivada CHECK (oculta_en IS NULL OR NOT activa);

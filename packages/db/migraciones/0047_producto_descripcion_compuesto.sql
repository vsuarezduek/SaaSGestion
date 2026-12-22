-- 0047 · Descripción libre y casilla «Compuesto por otros productos» (D-098, D-099). Aditiva.
-- descripcion: texto libre de la ficha (medidas, papel, impresión, enlace de Drive de una etiqueta…), hasta 2000 letras.
-- compuesto: como el «fx» del prototipo. Solo los productos compuestos muestran la receta y la elaboración. Se marcan de entrada
-- los que ya tienen receta cargada; el resto se tilda desde «Modificar».
ALTER TABLE productos ADD COLUMN descripcion text CHECK (descripcion IS NULL OR length(descripcion) <= 2000);
ALTER TABLE productos ADD COLUMN compuesto boolean NOT NULL DEFAULT false;
UPDATE productos p SET compuesto = true WHERE EXISTS (SELECT 1 FROM receta_ingredientes r WHERE r.producto_id = p.id);

-- Historial del producto (D-054): los dos campos nuevos también quedan anotados, con el mismo origen y usuario.
CREATE FUNCTION app.historial_producto_extra() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF NEW.descripcion IS DISTINCT FROM OLD.descripcion THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'descripcion', NULL, OLD.descripcion, NEW.descripcion); END IF;
  IF NEW.compuesto IS DISTINCT FROM OLD.compuesto THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'compuesto', NULL, OLD.compuesto::text, NEW.compuesto::text); END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER productos_historial_extra AFTER UPDATE OF descripcion, compuesto ON productos FOR EACH ROW EXECUTE FUNCTION app.historial_producto_extra();

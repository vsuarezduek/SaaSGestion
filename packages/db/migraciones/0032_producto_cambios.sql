-- 0032 · Historial de cambios del producto (D-054). Aditiva.
-- Registra cada cambio de datos, costo y precio de un producto, con quién lo hizo y de dónde vino.
-- Orígenes: edición manual, compra, masiva, importación o receta. Lo carga un trigger, así ningún camino se lo saltea.
-- La aplicación indica el usuario y el origen con set_config('app.usuario_id' / 'app.origen', …, true) dentro de la transacción;
-- si no los indica, queda sin usuario y con origen «sistema». Ventas, compras y stock ya tienen sus libros: no se repiten acá.
-- Es un registro: solo se agrega. No lleva FK al producto, para que eliminar un producto sin movimientos siga funcionando
-- (los precios se borran solo al eliminar el producto, así que ese borrado no se anota).
CREATE TABLE producto_cambios (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  producto_id uuid NOT NULL,
  fecha       timestamptz NOT NULL DEFAULT now(),
  usuario_id  uuid,
  origen      text NOT NULL CHECK (origen IN ('manual', 'compra', 'masiva', 'importacion', 'receta', 'sistema')),
  campo       text NOT NULL CHECK (length(campo) <= 60),
  lista_id    uuid,                                     -- solo en los cambios de precio
  antes       text CHECK (antes IS NULL OR length(antes) <= 500),
  despues     text CHECK (despues IS NULL OR length(despues) <= 500)
);
CREATE INDEX ON producto_cambios (tenant_id, producto_id, fecha DESC);

ALTER TABLE producto_cambios ENABLE ROW LEVEL SECURITY;
ALTER TABLE producto_cambios FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON producto_cambios USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT ON producto_cambios TO app_user;
CREATE TRIGGER producto_cambios_solo_agregar BEFORE UPDATE OR DELETE ON producto_cambios FOR EACH ROW EXECUTE FUNCTION app.solo_agregar();
CREATE TRIGGER producto_cambios_no_truncar BEFORE TRUNCATE ON producto_cambios FOR EACH STATEMENT EXECUTE FUNCTION app.solo_agregar();

CREATE FUNCTION app.anotar_cambio_producto(p_tenant uuid, p_producto uuid, p_campo text, p_lista uuid, p_antes text, p_despues text) RETURNS void LANGUAGE plpgsql AS
$$
DECLARE
  v_origen text := COALESCE(NULLIF(current_setting('app.origen', true), ''), 'sistema');
  v_usuario uuid := NULLIF(current_setting('app.usuario_id', true), '')::uuid;
BEGIN
  IF v_origen NOT IN ('manual', 'compra', 'masiva', 'importacion', 'receta', 'sistema') THEN v_origen := 'sistema'; END IF;
  INSERT INTO producto_cambios (tenant_id, producto_id, usuario_id, origen, campo, lista_id, antes, despues)
  VALUES (p_tenant, p_producto, v_usuario, v_origen, p_campo, p_lista, left(p_antes, 500), left(p_despues, 500));
END
$$;

CREATE FUNCTION app.historial_producto() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'alta', NULL, NULL, NEW.nombre);
    RETURN NULL;
  END IF;
  IF NEW.codigo IS DISTINCT FROM OLD.codigo THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'codigo', NULL, OLD.codigo, NEW.codigo); END IF;
  IF NEW.nombre IS DISTINCT FROM OLD.nombre THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'nombre', NULL, OLD.nombre, NEW.nombre); END IF;
  IF NEW.rubro_id IS DISTINCT FROM OLD.rubro_id THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'rubro',
    NULL, (SELECT nombre FROM rubros WHERE id = OLD.rubro_id), (SELECT nombre FROM rubros WHERE id = NEW.rubro_id)); END IF;
  IF NEW.tipo IS DISTINCT FROM OLD.tipo THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'tipo', NULL, OLD.tipo, NEW.tipo); END IF;
  IF NEW.unidad IS DISTINCT FROM OLD.unidad THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'unidad', NULL, OLD.unidad, NEW.unidad); END IF;
  IF NEW.costo IS DISTINCT FROM OLD.costo THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'costo', NULL, OLD.costo::text, NEW.costo::text); END IF;
  IF NEW.iva IS DISTINCT FROM OLD.iva THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'iva', NULL, OLD.iva::text, NEW.iva::text); END IF;
  IF NEW.vendible IS DISTINCT FROM OLD.vendible THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'vendible', NULL, OLD.vendible::text, NEW.vendible::text); END IF;
  IF NEW.comprable IS DISTINCT FROM OLD.comprable THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'comprable', NULL, OLD.comprable::text, NEW.comprable::text); END IF;
  IF NEW.activo IS DISTINCT FROM OLD.activo THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'activo', NULL, OLD.activo::text, NEW.activo::text); END IF;
  IF NEW.stock_minimo IS DISTINCT FROM OLD.stock_minimo THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'stock_minimo', NULL, OLD.stock_minimo::text, NEW.stock_minimo::text); END IF;
  IF NEW.stock_ideal IS DISTINCT FROM OLD.stock_ideal THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'stock_ideal', NULL, OLD.stock_ideal::text, NEW.stock_ideal::text); END IF;
  IF NEW.proveedor_id IS DISTINCT FROM OLD.proveedor_id THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'proveedor',
    NULL, (SELECT nombre FROM proveedores WHERE id = OLD.proveedor_id), (SELECT nombre FROM proveedores WHERE id = NEW.proveedor_id)); END IF;
  IF NEW.datos_extra IS DISTINCT FROM OLD.datos_extra THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'datos_extra', NULL, OLD.datos_extra::text, NEW.datos_extra::text); END IF;
  IF NEW.publicado_web IS DISTINCT FROM OLD.publicado_web THEN PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.id, 'publicado_web', NULL, OLD.publicado_web::text, NEW.publicado_web::text); END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER productos_historial AFTER INSERT OR UPDATE ON productos FOR EACH ROW EXECUTE FUNCTION app.historial_producto();

CREATE FUNCTION app.historial_precio() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.producto_id, 'precio', NEW.lista_id, NULL, NEW.precio::text);
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.precio IS DISTINCT FROM OLD.precio THEN
      PERFORM app.anotar_cambio_producto(NEW.tenant_id, NEW.producto_id, 'precio', NEW.lista_id, OLD.precio::text, NEW.precio::text);
    END IF;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER producto_precios_historial AFTER INSERT OR UPDATE ON producto_precios FOR EACH ROW EXECUTE FUNCTION app.historial_precio();

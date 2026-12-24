-- 0049 · Plataforma: suspender y dar de baja comercios, ficha de cada comercio y versión en los comunicados (D-106). Aditiva.
--
-- «Baja» es una eliminación reversible: el comercio queda sin acceso y oculto de la lista, pero sus datos se conservan
-- (caja, stock y cuenta corriente son libros que no se borran). Se puede reactivar.
-- Las funciones nuevas son, como las de la 0048, solo para plataforma_user y devuelven cantidades, fechas y totales,
-- nunca nombres de clientes, productos ni el contenido de los comprobantes.

ALTER TABLE tenants DROP CONSTRAINT tenants_estado_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_estado_check CHECK (estado IN ('prueba','activo','atrasado','suspendido','baja'));

-- El estado solo lo cambia la plataforma: el comercio (app_user) puede cambiar su nombre, rubro y zona horaria, no su estado.
REVOKE UPDATE ON tenants FROM app_user;
GRANT UPDATE (nombre, rubro, zona_horaria) ON tenants TO app_user;

-- Versión del sistema que anuncia un comunicado de actualización (para saber cuál fue la última avisada).
ALTER TABLE comunicados ADD COLUMN version text CHECK (version IS NULL OR version ~ '^[0-9]+\.[0-9]+(\.[0-9]+)?$');

-- Cambiar el estado de un comercio. Suspender o dar de baja corta además las sesiones abiertas.
CREATE FUNCTION app.plataforma_estado_comercio(p_tenant uuid, p_estado text, p_autor text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
DECLARE v_antes text;
BEGIN
  IF p_estado NOT IN ('prueba','activo','atrasado','suspendido','baja') THEN RAISE EXCEPTION 'Estado inválido'; END IF;
  SELECT estado INTO v_antes FROM tenants WHERE id = p_tenant FOR UPDATE;
  IF v_antes IS NULL THEN RAISE EXCEPTION 'No existe el comercio' USING ERRCODE = 'no_data_found'; END IF;
  IF v_antes = p_estado THEN RETURN; END IF;
  UPDATE tenants SET estado = p_estado WHERE id = p_tenant;
  IF p_estado IN ('suspendido','baja') THEN DELETE FROM sesiones WHERE tenant_id = p_tenant; END IF;
  INSERT INTO auditoria (tenant_id, usuario_id, accion, entidad, entidad_id, antes, despues)
    VALUES (p_tenant, NULL, 'cambiar_estado', 'comercio', p_tenant::text, jsonb_build_object('estado', v_antes),
            jsonb_build_object('estado', p_estado, 'autor', p_autor, 'plataforma', true));
END
$$;

-- Usuarios del comercio con su uso.
CREATE FUNCTION app.plataforma_usuarios(p_tenant uuid)
RETURNS TABLE (nombre text, email text, rol text, activo boolean, creado_en timestamptz, ultimo_ingreso timestamptz,
               acciones_30 int, ventas_30 int, ultima_accion timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT u.nombre, u.email::text, u.rol, u.activo, u.creado_en, u.ultimo_ingreso,
         (SELECT count(*)::int FROM auditoria a WHERE a.tenant_id = p_tenant AND a.usuario_id = u.id AND a.creado_en > now() - interval '30 days'),
         (SELECT count(*)::int FROM ventas v WHERE v.tenant_id = p_tenant AND v.usuario_id = u.id AND v.estado = 'cerrada' AND v.fecha > now() - interval '30 days'),
         (SELECT max(a.creado_en) FROM auditoria a WHERE a.tenant_id = p_tenant AND a.usuario_id = u.id)
    FROM usuarios u WHERE u.tenant_id = p_tenant
   ORDER BY u.activo DESC, u.ultimo_ingreso DESC NULLS LAST, u.nombre
$$;

-- Qué secciones usa: operaciones de la auditoría de los últimos p_dias, por entidad y acción.
CREATE FUNCTION app.plataforma_actividad(p_tenant uuid, p_dias int)
RETURNS TABLE (entidad text, accion text, cantidad int, ultima timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT a.entidad, a.accion, count(*)::int, max(a.creado_en)
    FROM auditoria a WHERE a.tenant_id = p_tenant AND a.creado_en > now() - make_interval(days => p_dias)
   GROUP BY a.entidad, a.accion ORDER BY count(*) DESC
$$;

-- Actividad por día (hora de Argentina) de los últimos p_dias.
CREATE FUNCTION app.plataforma_actividad_diaria(p_tenant uuid, p_dias int)
RETURNS TABLE (dia date, operaciones int, usuarios int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT (a.creado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, count(*)::int, count(DISTINCT a.usuario_id)::int
    FROM auditoria a WHERE a.tenant_id = p_tenant AND a.creado_en > now() - make_interval(days => p_dias)
   GROUP BY 1 ORDER BY 1
$$;

-- Ventas y compras cerradas por mes (hora de Argentina), últimos 12 meses: cantidad y total.
CREATE FUNCTION app.plataforma_movimiento_mensual(p_tenant uuid)
RETURNS TABLE (mes date, ventas int, total_ventas numeric, compras int, total_compras numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  WITH meses AS (
    SELECT generate_series(date_trunc('month', (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')) - interval '11 months',
                           date_trunc('month', (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')), interval '1 month')::date AS mes
  ), v AS (
    SELECT date_trunc('month', fecha AT TIME ZONE 'America/Argentina/Buenos_Aires')::date AS mes, count(*)::int AS n, sum(total) AS t
      FROM ventas WHERE tenant_id = p_tenant AND estado = 'cerrada' GROUP BY 1
  ), c AS (
    SELECT date_trunc('month', fecha AT TIME ZONE 'America/Argentina/Buenos_Aires')::date AS mes, count(*)::int AS n, sum(total) AS t
      FROM compras WHERE tenant_id = p_tenant AND estado = 'cerrada' GROUP BY 1
  )
  SELECT m.mes, coalesce(v.n, 0), coalesce(v.t, 0)::numeric(14,2), coalesce(c.n, 0), coalesce(c.t, 0)::numeric(14,2)
    FROM meses m LEFT JOIN v ON v.mes = m.mes LEFT JOIN c ON c.mes = m.mes ORDER BY m.mes
$$;

-- Cantidad de datos del comercio, tabla por tabla.
CREATE FUNCTION app.plataforma_datos_tablas(p_tenant uuid)
RETURNS TABLE (tabla text, registros bigint, bytes bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
DECLARE t record; consulta text := '';
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
      JOIN information_schema.tables x ON x.table_schema = c.table_schema AND x.table_name = c.table_name AND x.table_type = 'BASE TABLE'
     WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND c.table_name <> 'comunicados'
     ORDER BY c.table_name
  LOOP
    consulta := consulta || CASE WHEN consulta = '' THEN '' ELSE ' UNION ALL ' END
      || format('SELECT %L::text AS tabla, count(*) AS n, coalesce(sum(pg_column_size(x.*)), 0) AS b FROM %I x WHERE tenant_id = $1', t.table_name, t.table_name);
  END LOOP;
  IF consulta = '' THEN RETURN; END IF;
  RETURN QUERY EXECUTE 'SELECT tabla, n::bigint, b::bigint FROM (' || consulta || ') s WHERE n > 0 ORDER BY b DESC' USING p_tenant;
END
$$;

-- Cómo está configurado: qué funciones usa.
CREATE FUNCTION app.plataforma_configuracion(p_tenant uuid)
RETURNS TABLE (cajas int, medios_pago int, listas int, rubros int, recetas int, revendedores int, correo text, arca text,
               comprobantes_arca int, condicion_iva text, tiene_logo boolean, mails_enviados int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT (SELECT count(*)::int FROM cajas x WHERE x.tenant_id = p_tenant),
         (SELECT count(*)::int FROM medios_pago x WHERE x.tenant_id = p_tenant),
         (SELECT count(*)::int FROM listas_precios x WHERE x.tenant_id = p_tenant),
         (SELECT count(*)::int FROM rubros x WHERE x.tenant_id = p_tenant),
         (SELECT count(DISTINCT x.producto_id)::int FROM receta_ingredientes x WHERE x.tenant_id = p_tenant),
         (SELECT count(*)::int FROM proveedores x WHERE x.tenant_id = p_tenant AND x.activo AND x.es_revendedor),
         (SELECT x.proveedor FROM correo_conexion x WHERE x.tenant_id = p_tenant),
         (SELECT x.estado FROM arca_conexion x WHERE x.tenant_id = p_tenant),
         (SELECT count(*)::int FROM comprobantes_arca x WHERE x.tenant_id = p_tenant),
         (SELECT x.condicion_iva FROM empresa x WHERE x.tenant_id = p_tenant),
         coalesce((SELECT x.logo IS NOT NULL FROM empresa x WHERE x.tenant_id = p_tenant), false),
         (SELECT count(*)::int FROM correo_envios x WHERE x.tenant_id = p_tenant)
$$;

-- Últimas operaciones: qué, de qué tipo, quién y cuándo. Sin el contenido (antes/después) de la auditoría.
CREATE FUNCTION app.plataforma_ultimas_operaciones(p_tenant uuid, p_cantidad int)
RETURNS TABLE (accion text, entidad text, usuario text, creado_en timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT a.accion, a.entidad, u.nombre, a.creado_en
    FROM auditoria a LEFT JOIN usuarios u ON u.tenant_id = a.tenant_id AND u.id = a.usuario_id
   WHERE a.tenant_id = p_tenant ORDER BY a.creado_en DESC, a.id DESC LIMIT least(p_cantidad, 200)
$$;

-- Comunicados: como la de la 0048, más la versión. Con otro nombre para no cambiar la función anterior.
CREATE FUNCTION app.plataforma_comunicados_v2()
RETURNS TABLE (id uuid, tipo text, titulo text, cuerpo text, tenant_id uuid, comercio text, autor_nombre text,
               publicado_en timestamptz, retirado_en timestamptz, lectores int, comercios_lectores int, version text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT c.id, c.tipo, c.titulo, c.cuerpo, c.tenant_id, t.nombre, c.autor_nombre, c.publicado_en, c.retirado_en,
         (SELECT count(*)::int FROM comunicados_leidos l WHERE l.comunicado_id = c.id),
         (SELECT count(DISTINCT l.tenant_id)::int FROM comunicados_leidos l WHERE l.comunicado_id = c.id),
         c.version
    FROM comunicados c LEFT JOIN tenants t ON t.id = c.tenant_id
   ORDER BY c.publicado_en DESC
$$;

CREATE FUNCTION app.plataforma_publicar_v2(p_tipo text, p_titulo text, p_cuerpo text, p_tenant uuid, p_autor text, p_version text)
RETURNS uuid
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ INSERT INTO comunicados (tipo, titulo, cuerpo, tenant_id, autor_nombre, version) VALUES (p_tipo, p_titulo, p_cuerpo, p_tenant, p_autor, p_version) RETURNING id $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'app.plataforma_estado_comercio(uuid, text, text)', 'app.plataforma_usuarios(uuid)', 'app.plataforma_actividad(uuid, int)',
    'app.plataforma_actividad_diaria(uuid, int)', 'app.plataforma_movimiento_mensual(uuid)', 'app.plataforma_datos_tablas(uuid)',
    'app.plataforma_configuracion(uuid)', 'app.plataforma_ultimas_operaciones(uuid, int)', 'app.plataforma_comunicados_v2()',
    'app.plataforma_publicar_v2(text, text, text, uuid, text, text)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO plataforma_user', f);
  END LOOP;
END $$;

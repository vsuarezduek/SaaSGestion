-- 0048 · Panel de la plataforma, consultas de soporte y comunicados (D-105). Aditiva.
--
-- Del lado de cada comercio (con tenant_id y RLS, como todo):
--   consultas          una consulta de soporte con su asunto y estado
--   consulta_mensajes  la conversación (solo de agregado); el comercio nunca puede escribir como «plataforma»
--   comunicados_leidos qué usuario leyó qué comunicado
-- De la plataforma:
--   comunicados        los escribe el administrador de SaaS Gestión. tenant_id NULL = para todos los comercios;
--                      con tenant_id, solo para ese. Cada comercio ve, por RLS, los suyos y los generales.
--
-- Lectura entre comercios: solo con las funciones app.plataforma_* (SECURITY DEFINER), que se otorgan a un rol aparte,
-- plataforma_user, y NO a app_user. Así ningún camino del panel de un comercio (conTenant, app_user) puede llamarlas.
-- Devuelven cantidades y fechas, nunca el contenido de ventas, clientes o productos de un comercio.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plataforma_user') THEN
    CREATE ROLE plataforma_user NOLOGIN NOBYPASSRLS;
  END IF;
END $$;
-- La conexión de la aplicación pasa a este rol con SET LOCAL ROLE (igual que con app_user, migración 0002).
DO $$ BEGIN
  IF current_user <> 'plataforma_user' THEN
    IF current_setting('server_version_num')::int >= 160000 THEN
      EXECUTE format('GRANT plataforma_user TO %I WITH SET TRUE, INHERIT FALSE', current_user);
    ELSE
      EXECUTE format('GRANT plataforma_user TO %I', current_user);
    END IF;
  END IF;
END $$;
GRANT USAGE ON SCHEMA app TO plataforma_user;

-- ───────── Consultas de soporte ─────────
CREATE TABLE consultas (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id),
  usuario_id      uuid,
  autor_nombre    text NOT NULL CHECK (length(btrim(autor_nombre)) > 0),
  asunto          text NOT NULL CHECK (length(btrim(asunto)) BETWEEN 1 AND 150),
  estado          text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta','respondida','cerrada')),
  creado_en       timestamptz NOT NULL DEFAULT now(),
  actualizada_en  timestamptz NOT NULL DEFAULT now(),
  -- Hasta cuándo leyó cada lado: lo que llegó después se muestra como nuevo.
  vista_comercio_en   timestamptz NOT NULL DEFAULT now(),
  vista_plataforma_en timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, usuario_id) REFERENCES usuarios (tenant_id, id)
);
CREATE INDEX consultas_tenant ON consultas (tenant_id, actualizada_en DESC);
CREATE INDEX consultas_fecha ON consultas (actualizada_en DESC);
ALTER TABLE consultas ENABLE ROW LEVEL SECURITY;
ALTER TABLE consultas FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON consultas USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT ON consultas TO app_user;
GRANT UPDATE (estado, actualizada_en, vista_comercio_en) ON consultas TO app_user;

CREATE TABLE consulta_mensajes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  consulta_id     uuid NOT NULL,
  de_plataforma   boolean NOT NULL DEFAULT false,
  usuario_id      uuid,
  autor_nombre    text NOT NULL CHECK (length(btrim(autor_nombre)) > 0),
  texto           text NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 5000),
  creado_en       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, consulta_id) REFERENCES consultas (tenant_id, id)
);
CREATE INDEX consulta_mensajes_consulta ON consulta_mensajes (tenant_id, consulta_id, creado_en);
ALTER TABLE consulta_mensajes ENABLE ROW LEVEL SECURITY;
ALTER TABLE consulta_mensajes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON consulta_mensajes FOR SELECT USING (tenant_id = app.tenant_id());
-- El comercio solo agrega mensajes propios: las respuestas de la plataforma entran por app.plataforma_responder.
CREATE POLICY agregar_propio ON consulta_mensajes FOR INSERT WITH CHECK (tenant_id = app.tenant_id() AND NOT de_plataforma);
CREATE TRIGGER consulta_mensajes_solo_agregar BEFORE UPDATE OR DELETE ON consulta_mensajes
  FOR EACH ROW EXECUTE FUNCTION app.solo_agregar();
GRANT SELECT, INSERT ON consulta_mensajes TO app_user;

-- ───────── Comunicados ─────────
CREATE TABLE comunicados (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid REFERENCES tenants(id),            -- NULL = para todos los comercios
  tipo          text NOT NULL DEFAULT 'novedad' CHECK (tipo IN ('novedad','actualizacion','importante')),
  titulo        text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 150),
  cuerpo        text NOT NULL CHECK (length(btrim(cuerpo)) BETWEEN 1 AND 10000),
  autor_nombre  text NOT NULL,
  publicado_en  timestamptz NOT NULL DEFAULT now(),
  retirado_en   timestamptz
);
CREATE INDEX comunicados_fecha ON comunicados (publicado_en DESC);
ALTER TABLE comunicados ENABLE ROW LEVEL SECURITY;
ALTER TABLE comunicados FORCE ROW LEVEL SECURITY;
CREATE POLICY para_el_comercio ON comunicados FOR SELECT
  USING (retirado_en IS NULL AND app.tenant_id() IS NOT NULL AND (tenant_id IS NULL OR tenant_id = app.tenant_id()));
GRANT SELECT ON comunicados TO app_user;

CREATE TABLE comunicados_leidos (
  tenant_id      uuid NOT NULL,
  usuario_id     uuid NOT NULL,
  comunicado_id  uuid NOT NULL REFERENCES comunicados(id),
  leido_en       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, usuario_id, comunicado_id),
  FOREIGN KEY (tenant_id, usuario_id) REFERENCES usuarios (tenant_id, id)
);
ALTER TABLE comunicados_leidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE comunicados_leidos FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON comunicados_leidos USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT ON comunicados_leidos TO app_user;

-- ───────── Funciones de la plataforma (solo plataforma_user) ─────────

-- Un renglón por comercio con cantidades y fechas de uso. Nada del contenido.
CREATE FUNCTION app.plataforma_comercios()
RETURNS TABLE (
  id uuid, slug text, nombre text, rubro text, estado text, creado_en timestamptz, alta_publica boolean,
  usuarios int, ultimo_ingreso timestamptz, ultima_actividad timestamptz, dias_activos_30 int,
  productos int, clientes int, proveedores int, ventas int, ventas_30 int, compras int,
  consultas_abiertas int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT t.id, t.slug::text, t.nombre, t.rubro, t.estado, t.creado_en,
         EXISTS (SELECT 1 FROM altas_prueba a WHERE a.tenant_id = t.id),
         (SELECT count(*)::int FROM usuarios u WHERE u.tenant_id = t.id AND u.activo),
         (SELECT max(u.ultimo_ingreso) FROM usuarios u WHERE u.tenant_id = t.id),
         (SELECT max(a.creado_en) FROM auditoria a WHERE a.tenant_id = t.id),
         (SELECT count(DISTINCT (a.creado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date)::int
            FROM auditoria a WHERE a.tenant_id = t.id AND a.creado_en > now() - interval '30 days'),
         (SELECT count(*)::int FROM productos p WHERE p.tenant_id = t.id AND p.activo),
         (SELECT count(*)::int FROM clientes c WHERE c.tenant_id = t.id AND c.activo),
         (SELECT count(*)::int FROM proveedores p WHERE p.tenant_id = t.id AND p.activo),
         (SELECT count(*)::int FROM ventas v WHERE v.tenant_id = t.id AND v.estado = 'cerrada'),
         (SELECT count(*)::int FROM ventas v WHERE v.tenant_id = t.id AND v.estado = 'cerrada' AND v.fecha > now() - interval '30 days'),
         (SELECT count(*)::int FROM compras c WHERE c.tenant_id = t.id AND c.estado = 'cerrada'),
         (SELECT count(*)::int FROM consultas q WHERE q.tenant_id = t.id AND q.estado <> 'cerrada')
    FROM tenants t
   ORDER BY t.creado_en
$$;

-- Cantidad de datos por comercio: renglones y tamaño aproximado (bytes de las filas, sin índices) de todas las
-- tablas con tenant_id. Recorre las tablas que haya, así las nuevas entran solas.
CREATE FUNCTION app.plataforma_datos()
RETURNS TABLE (tenant_id uuid, registros bigint, bytes bigint)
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
      || format('SELECT tenant_id, count(*) AS n, coalesce(sum(pg_column_size(x.*)), 0) AS b FROM %I x WHERE tenant_id IS NOT NULL GROUP BY tenant_id', t.table_name);
  END LOOP;
  IF consulta = '' THEN RETURN; END IF;
  RETURN QUERY EXECUTE 'SELECT tenant_id, sum(n)::bigint, sum(b)::bigint FROM (' || consulta || ') s GROUP BY tenant_id';
END
$$;

-- Tamaño total de la base, en bytes.
CREATE FUNCTION app.plataforma_tamano_base()
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT pg_database_size(current_database()) $$;

-- Consultas de todos los comercios, la más reciente primero, con cuántos mensajes del comercio no se leyeron.
CREATE FUNCTION app.plataforma_consultas()
RETURNS TABLE (id uuid, tenant_id uuid, comercio text, slug text, asunto text, estado text, autor_nombre text,
               creado_en timestamptz, actualizada_en timestamptz, mensajes int, sin_leer int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT q.id, q.tenant_id, t.nombre, t.slug::text, q.asunto, q.estado, q.autor_nombre, q.creado_en, q.actualizada_en,
         (SELECT count(*)::int FROM consulta_mensajes m WHERE m.consulta_id = q.id),
         (SELECT count(*)::int FROM consulta_mensajes m
           WHERE m.consulta_id = q.id AND NOT m.de_plataforma AND m.creado_en > coalesce(q.vista_plataforma_en, '-infinity'))
    FROM consultas q JOIN tenants t ON t.id = q.tenant_id
   ORDER BY q.actualizada_en DESC
$$;

-- Mensajes de una consulta. Marca la consulta como leída por la plataforma.
CREATE FUNCTION app.plataforma_mensajes(p_consulta uuid)
RETURNS TABLE (id uuid, de_plataforma boolean, autor_nombre text, texto text, creado_en timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
BEGIN
  UPDATE consultas SET vista_plataforma_en = now() WHERE consultas.id = p_consulta;
  RETURN QUERY SELECT m.id, m.de_plataforma, m.autor_nombre, m.texto, m.creado_en
                 FROM consulta_mensajes m WHERE m.consulta_id = p_consulta ORDER BY m.creado_en, m.id;
END
$$;

-- Respuesta de la plataforma: agrega el mensaje, deja la consulta «respondida» y lo anota en la auditoría del comercio.
CREATE FUNCTION app.plataforma_responder(p_consulta uuid, p_autor text, p_texto text)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
DECLARE v_tenant uuid; v_id uuid;
BEGIN
  SELECT q.tenant_id INTO v_tenant FROM consultas q WHERE q.id = p_consulta FOR UPDATE;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No existe la consulta' USING ERRCODE = 'no_data_found'; END IF;
  INSERT INTO consulta_mensajes (tenant_id, consulta_id, de_plataforma, autor_nombre, texto)
    VALUES (v_tenant, p_consulta, true, p_autor, p_texto) RETURNING consulta_mensajes.id INTO v_id;
  UPDATE consultas SET estado = 'respondida', actualizada_en = now(), vista_plataforma_en = now() WHERE consultas.id = p_consulta;
  INSERT INTO auditoria (tenant_id, usuario_id, accion, entidad, entidad_id, despues)
    VALUES (v_tenant, NULL, 'responder', 'consulta', p_consulta::text, jsonb_build_object('autor', p_autor, 'plataforma', true));
  RETURN v_id;
END
$$;

-- Cerrar (o reabrir) una consulta desde la plataforma.
CREATE FUNCTION app.plataforma_estado_consulta(p_consulta uuid, p_estado text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
DECLARE v_tenant uuid;
BEGIN
  IF p_estado NOT IN ('abierta','respondida','cerrada') THEN RAISE EXCEPTION 'Estado inválido'; END IF;
  UPDATE consultas SET estado = p_estado, actualizada_en = now() WHERE consultas.id = p_consulta RETURNING consultas.tenant_id INTO v_tenant;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No existe la consulta' USING ERRCODE = 'no_data_found'; END IF;
  INSERT INTO auditoria (tenant_id, usuario_id, accion, entidad, entidad_id, despues)
    VALUES (v_tenant, NULL, p_estado, 'consulta', p_consulta::text, jsonb_build_object('plataforma', true));
END
$$;

-- Publicar un comunicado (p_tenant NULL = para todos).
CREATE FUNCTION app.plataforma_publicar(p_tipo text, p_titulo text, p_cuerpo text, p_tenant uuid, p_autor text)
RETURNS uuid
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ INSERT INTO comunicados (tipo, titulo, cuerpo, tenant_id, autor_nombre) VALUES (p_tipo, p_titulo, p_cuerpo, p_tenant, p_autor) RETURNING id $$;

-- Retirar un comunicado: deja de verse en los comercios. No se borra.
CREATE FUNCTION app.plataforma_retirar(p_id uuid)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ UPDATE comunicados SET retirado_en = now() WHERE id = p_id AND retirado_en IS NULL $$;

-- Comunicados publicados, con a cuántos usuarios (y comercios) les llegó la lectura.
CREATE FUNCTION app.plataforma_comunicados()
RETURNS TABLE (id uuid, tipo text, titulo text, cuerpo text, tenant_id uuid, comercio text, autor_nombre text,
               publicado_en timestamptz, retirado_en timestamptz, lectores int, comercios_lectores int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT c.id, c.tipo, c.titulo, c.cuerpo, c.tenant_id, t.nombre, c.autor_nombre, c.publicado_en, c.retirado_en,
         (SELECT count(*)::int FROM comunicados_leidos l WHERE l.comunicado_id = c.id),
         (SELECT count(DISTINCT l.tenant_id)::int FROM comunicados_leidos l WHERE l.comunicado_id = c.id)
    FROM comunicados c LEFT JOIN tenants t ON t.id = c.tenant_id
   ORDER BY c.publicado_en DESC
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'app.plataforma_comercios()', 'app.plataforma_datos()', 'app.plataforma_tamano_base()',
    'app.plataforma_consultas()', 'app.plataforma_mensajes(uuid)', 'app.plataforma_responder(uuid, text, text)',
    'app.plataforma_estado_consulta(uuid, text)', 'app.plataforma_publicar(text, text, text, uuid, text)',
    'app.plataforma_retirar(uuid)', 'app.plataforma_comunicados()']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO plataforma_user', f);
  END LOOP;
END $$;

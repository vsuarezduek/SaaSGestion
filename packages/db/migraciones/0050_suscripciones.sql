-- 0050 · Cobro de suscripciones por transferencia (D-107). Aditiva.
--
--   plataforma_cobro             configuración del cobro de SaaS Gestión (una sola fila): precios, meses de prueba y
--                                cuenta para transferir. No es de un comercio: solo la leen y cambian las funciones.
--   suscripciones                una por comercio: hasta cuándo va la prueba y si es «sin cargo». La cambia solo la plataforma.
--   pagos_suscripcion            cada pago que informa un comercio, con su comprobante. Libro de solo agregar.
--   pagos_suscripcion_decisiones lo que decide la plataforma sobre cada pago (confirmado, rechazado o anulado), con el
--                                período que cubre. Libro de solo agregar: vale la última decisión de cada pago.
--   avisos_suscripcion           constancia de cada aviso por mail (fin de la prueba, vencimiento, atraso, suspensión),
--                                para no mandar dos veces el mismo.
--
-- Fechas: las de calendario (prueba, períodos) son días de Argentina e inclusivas: «hasta» es el último día cubierto.
-- Dinero: numeric(14,2).

-- ───────── Configuración del cobro ─────────
CREATE TABLE plataforma_cobro (
  id              boolean PRIMARY KEY DEFAULT true CHECK (id),
  precio_mensual  numeric(14,2) CHECK (precio_mensual IS NULL OR precio_mensual > 0),
  precio_anual    numeric(14,2) CHECK (precio_anual IS NULL OR precio_anual > 0),
  meses_prueba    int  NOT NULL DEFAULT 2 CHECK (meses_prueba BETWEEN 0 AND 24),
  alias           text CHECK (alias IS NULL OR length(alias) <= 60),
  cbu             text CHECK (cbu IS NULL OR cbu ~ '^\d{22}$'),
  titular         text CHECK (titular IS NULL OR length(titular) <= 120),
  banco           text CHECK (banco IS NULL OR length(banco) <= 80),
  cuit            text CHECK (cuit IS NULL OR cuit ~ '^\d{11}$'),
  actualizado_en  timestamptz NOT NULL DEFAULT now()
);
-- Precios y prueba que fijó el dueño el 24/12/2026. Se cambian desde Plataforma → Pagos.
INSERT INTO plataforma_cobro (id, precio_mensual, precio_anual, meses_prueba) VALUES (true, 35000, 350000, 2)
  ON CONFLICT (id) DO NOTHING;
ALTER TABLE plataforma_cobro ENABLE ROW LEVEL SECURITY;
ALTER TABLE plataforma_cobro FORCE ROW LEVEL SECURITY;
-- Sin políticas ni permisos: ni app_user ni plataforma_user la leen directo.

-- Hoy en Argentina.
CREATE FUNCTION app.hoy_ar() RETURNS date
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date $$;

-- ───────── Suscripción de cada comercio ─────────
CREATE TABLE suscripciones (
  tenant_id       uuid PRIMARY KEY REFERENCES tenants(id),
  sin_cargo       boolean NOT NULL DEFAULT false,
  prueba_hasta    date NOT NULL,
  actualizado_en  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE suscripciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE suscripciones FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON suscripciones FOR SELECT USING (tenant_id = app.tenant_id());
GRANT SELECT ON suscripciones TO app_user;

-- Los comercios que ya existen son de la casa (Mística y SaaS Gestión, según el dueño): quedan sin cargo.
-- Se cambia por comercio desde Plataforma → Pagos.
INSERT INTO suscripciones (tenant_id, sin_cargo, prueba_hasta)
  SELECT t.id, true, ((t.creado_en AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + make_interval(months => 2))::date - 1
    FROM tenants t
  ON CONFLICT (tenant_id) DO NOTHING;

-- Cada comercio nuevo arranca con la prueba de los meses configurados (hoy incluido).
CREATE FUNCTION app.suscripcion_inicial() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS
$$
DECLARE v_meses int;
BEGIN
  SELECT meses_prueba INTO v_meses FROM plataforma_cobro WHERE id;
  INSERT INTO suscripciones (tenant_id, prueba_hasta)
    VALUES (NEW.id, (app.hoy_ar() + make_interval(months => coalesce(v_meses, 2)))::date - 1)
    ON CONFLICT (tenant_id) DO NOTHING;
  RETURN NEW;
END
$$;
CREATE TRIGGER tenants_suscripcion AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.suscripcion_inicial();

-- ───────── Pagos informados por el comercio ─────────
CREATE TABLE pagos_suscripcion (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id),
  plan                text NOT NULL CHECK (plan IN ('mensual','anual')),
  precio_plan         numeric(14,2) NOT NULL CHECK (precio_plan > 0),   -- el precio que aceptó al informar
  importe             numeric(14,2) NOT NULL CHECK (importe > 0),       -- lo que dice que transfirió
  fecha_transferencia date NOT NULL,
  comprobante         bytea NOT NULL CHECK (octet_length(comprobante) BETWEEN 1 AND 4194304),
  comprobante_tipo    text NOT NULL CHECK (comprobante_tipo IN ('image/png','image/jpeg','application/pdf')),
  comprobante_nombre  text NOT NULL CHECK (length(comprobante_nombre) BETWEEN 1 AND 200),
  nota                text CHECK (nota IS NULL OR length(nota) <= 1000),
  terminos_version    text NOT NULL CHECK (terminos_version ~ '^\d{4}-\d{2}-\d{2}$'),
  usuario_id          uuid,
  autor_nombre        text NOT NULL CHECK (length(btrim(autor_nombre)) > 0),
  creado_en           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, usuario_id) REFERENCES usuarios (tenant_id, id)
);
CREATE INDEX pagos_suscripcion_tenant ON pagos_suscripcion (tenant_id, creado_en DESC);
CREATE INDEX pagos_suscripcion_fecha ON pagos_suscripcion (creado_en DESC);
ALTER TABLE pagos_suscripcion ENABLE ROW LEVEL SECURITY;
ALTER TABLE pagos_suscripcion FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON pagos_suscripcion USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
CREATE TRIGGER pagos_suscripcion_solo_agregar BEFORE UPDATE OR DELETE ON pagos_suscripcion
  FOR EACH ROW EXECUTE FUNCTION app.solo_agregar();
GRANT SELECT, INSERT ON pagos_suscripcion TO app_user;

-- ───────── Decisiones de la plataforma sobre cada pago ─────────
CREATE TABLE pagos_suscripcion_decisiones (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL,
  pago_id        uuid NOT NULL,
  decision       text NOT NULL CHECK (decision IN ('confirmado','rechazado','anulado')),
  motivo         text CHECK (motivo IS NULL OR length(motivo) <= 500),
  periodo_desde  date,
  periodo_hasta  date,
  autor_nombre   text NOT NULL CHECK (length(btrim(autor_nombre)) > 0),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, pago_id) REFERENCES pagos_suscripcion (tenant_id, id),
  -- Confirmar fija el período que cubre; rechazar o anular no, y piden un motivo.
  CHECK (decision <> 'confirmado' OR (periodo_desde IS NOT NULL AND periodo_hasta IS NOT NULL AND periodo_hasta >= periodo_desde)),
  CHECK (decision = 'confirmado' OR (periodo_desde IS NULL AND periodo_hasta IS NULL AND length(btrim(coalesce(motivo, ''))) > 0))
);
CREATE INDEX pagos_suscripcion_decisiones_pago ON pagos_suscripcion_decisiones (pago_id, creado_en DESC);
CREATE INDEX pagos_suscripcion_decisiones_tenant ON pagos_suscripcion_decisiones (tenant_id);
ALTER TABLE pagos_suscripcion_decisiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE pagos_suscripcion_decisiones FORCE ROW LEVEL SECURITY;
-- El comercio ve lo que se decidió sobre sus pagos (y el motivo de un rechazo). Solo la plataforma decide.
CREATE POLICY tenant_propio ON pagos_suscripcion_decisiones FOR SELECT USING (tenant_id = app.tenant_id());
CREATE TRIGGER pagos_suscripcion_decisiones_solo_agregar BEFORE UPDATE OR DELETE ON pagos_suscripcion_decisiones
  FOR EACH ROW EXECUTE FUNCTION app.solo_agregar();
GRANT SELECT ON pagos_suscripcion_decisiones TO app_user;

-- ───────── Constancia de avisos por mail ─────────
CREATE TABLE avisos_suscripcion (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  tipo        text NOT NULL CHECK (tipo IN ('fin_prueba','por_vencer','vencido','aviso_suspension')),
  referencia  date NOT NULL,          -- el vencimiento al que se refiere
  resultado   text NOT NULL CHECK (resultado IN ('enviado','error','sin_correo')),
  creado_en   timestamptz NOT NULL DEFAULT now()
);
-- Un mismo aviso sale una sola vez; si falló, se reintenta en la próxima corrida.
CREATE UNIQUE INDEX avisos_suscripcion_unico ON avisos_suscripcion (tenant_id, tipo, referencia) WHERE resultado = 'enviado';
ALTER TABLE avisos_suscripcion ENABLE ROW LEVEL SECURITY;
ALTER TABLE avisos_suscripcion FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_propio ON avisos_suscripcion FOR SELECT USING (tenant_id = app.tenant_id());
CREATE TRIGGER avisos_suscripcion_solo_agregar BEFORE UPDATE OR DELETE ON avisos_suscripcion
  FOR EACH ROW EXECUTE FUNCTION app.solo_agregar();
GRANT SELECT ON avisos_suscripcion TO app_user;

-- ───────── Estado de la suscripción (una sola definición, la usan el comercio y la plataforma) ─────────
-- cubierto_hasta = el último día cubierto: el fin de la prueba o el último período confirmado (el que llegue más lejos).
-- Un pago cuenta si su última decisión es «confirmado».
CREATE FUNCTION app.suscripcion_estado(p_tenant uuid)
RETURNS TABLE (sin_cargo boolean, prueba_hasta date, pagado_hasta date, cubierto_hasta date, plan text,
               pendientes int, dias_atraso int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  WITH ultima AS (
    SELECT DISTINCT ON (d.pago_id) d.pago_id, d.decision, d.periodo_hasta
      FROM pagos_suscripcion_decisiones d WHERE d.tenant_id = p_tenant
     ORDER BY d.pago_id, d.creado_en DESC, d.id DESC
  ), conf AS (
    SELECT max(u.periodo_hasta) AS hasta FROM ultima u WHERE u.decision = 'confirmado'
  )
  SELECT s.sin_cargo, s.prueba_hasta, conf.hasta,
         greatest(s.prueba_hasta, conf.hasta),
         (SELECT p.plan FROM pagos_suscripcion p JOIN ultima u ON u.pago_id = p.id AND u.decision = 'confirmado'
           WHERE p.tenant_id = p_tenant ORDER BY u.periodo_hasta DESC LIMIT 1),
         (SELECT count(*)::int FROM pagos_suscripcion p WHERE p.tenant_id = p_tenant
             AND NOT EXISTS (SELECT 1 FROM ultima u WHERE u.pago_id = p.id)),
         CASE WHEN s.sin_cargo THEN 0 ELSE greatest(0, app.hoy_ar() - greatest(s.prueba_hasta, conf.hasta)) END
    FROM suscripciones s, conf
   WHERE s.tenant_id = p_tenant
$$;

-- Para el comercio: su propia suscripción (el comercio fijado) y los datos para transferir.
CREATE FUNCTION app.mi_suscripcion()
RETURNS TABLE (sin_cargo boolean, prueba_hasta date, pagado_hasta date, cubierto_hasta date, plan text,
               pendientes int, dias_atraso int, estado_comercio text,
               precio_mensual numeric, precio_anual numeric, alias text, cbu text, titular text, banco text, cuit text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT e.*, t.estado, c.precio_mensual, c.precio_anual, c.alias, c.cbu, c.titular, c.banco, c.cuit
    FROM app.suscripcion_estado(app.tenant_id()) e
    JOIN tenants t ON t.id = app.tenant_id()
    LEFT JOIN plataforma_cobro c ON c.id
   WHERE app.tenant_id() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION app.suscripcion_estado(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.mi_suscripcion() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.mi_suscripcion() TO app_user;
-- Los meses de prueba, para la página principal (antes de que exista el comercio).
CREATE FUNCTION app.meses_prueba() RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT coalesce((SELECT meses_prueba FROM plataforma_cobro WHERE id), 2) $$;
REVOKE ALL ON FUNCTION app.meses_prueba() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.meses_prueba() TO app_user;

-- ───────── Funciones de la plataforma (solo plataforma_user) ─────────

CREATE FUNCTION app.plataforma_cobro()
RETURNS TABLE (precio_mensual numeric, precio_anual numeric, meses_prueba int, alias text, cbu text, titular text,
               banco text, cuit text, actualizado_en timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT precio_mensual, precio_anual, meses_prueba, alias, cbu, titular, banco, cuit, actualizado_en FROM plataforma_cobro WHERE id $$;

CREATE FUNCTION app.plataforma_guardar_cobro(p_mensual numeric, p_anual numeric, p_meses int, p_alias text, p_cbu text,
                                             p_titular text, p_banco text, p_cuit text)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  INSERT INTO plataforma_cobro (id, precio_mensual, precio_anual, meses_prueba, alias, cbu, titular, banco, cuit, actualizado_en)
  VALUES (true, p_mensual, p_anual, p_meses, p_alias, p_cbu, p_titular, p_banco, p_cuit, now())
  ON CONFLICT (id) DO UPDATE SET precio_mensual = EXCLUDED.precio_mensual, precio_anual = EXCLUDED.precio_anual,
    meses_prueba = EXCLUDED.meses_prueba, alias = EXCLUDED.alias, cbu = EXCLUDED.cbu, titular = EXCLUDED.titular,
    banco = EXCLUDED.banco, cuit = EXCLUDED.cuit, actualizado_en = now()
$$;

-- Un renglón por comercio con su suscripción.
CREATE FUNCTION app.plataforma_suscripciones()
RETURNS TABLE (tenant_id uuid, nombre text, slug text, estado text, sin_cargo boolean, prueba_hasta date,
               pagado_hasta date, cubierto_hasta date, plan text, pendientes int, dias_atraso int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT t.id, t.nombre, t.slug::text, t.estado, e.sin_cargo, e.prueba_hasta, e.pagado_hasta, e.cubierto_hasta, e.plan,
         e.pendientes, e.dias_atraso
    FROM tenants t CROSS JOIN LATERAL app.suscripcion_estado(t.id) e
   ORDER BY t.creado_en
$$;

-- Cambiar la prueba o el «sin cargo» de un comercio. Queda en la auditoría del comercio.
CREATE FUNCTION app.plataforma_guardar_suscripcion(p_tenant uuid, p_sin_cargo boolean, p_prueba_hasta date, p_autor text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
DECLARE v_antes jsonb;
BEGIN
  SELECT jsonb_build_object('sin_cargo', s.sin_cargo, 'prueba_hasta', s.prueba_hasta) INTO v_antes
    FROM suscripciones s WHERE s.tenant_id = p_tenant FOR UPDATE;
  IF v_antes IS NULL THEN RAISE EXCEPTION 'No existe el comercio' USING ERRCODE = 'no_data_found'; END IF;
  UPDATE suscripciones SET sin_cargo = p_sin_cargo, prueba_hasta = p_prueba_hasta, actualizado_en = now()
   WHERE suscripciones.tenant_id = p_tenant;
  INSERT INTO auditoria (tenant_id, usuario_id, accion, entidad, entidad_id, antes, despues)
    VALUES (p_tenant, NULL, 'modificar', 'suscripcion', p_tenant::text, v_antes,
            jsonb_build_object('sin_cargo', p_sin_cargo, 'prueba_hasta', p_prueba_hasta, 'autor', p_autor, 'plataforma', true));
END
$$;

-- Pagos informados de todos los comercios, el más reciente primero, con su última decisión (sin el comprobante).
CREATE FUNCTION app.plataforma_pagos()
RETURNS TABLE (id uuid, tenant_id uuid, comercio text, slug text, plan text, precio_plan numeric, importe numeric,
               fecha_transferencia date, comprobante_tipo text, comprobante_nombre text, comprobante_bytes int, nota text,
               autor_nombre text, creado_en timestamptz, decision text, motivo text, periodo_desde date, periodo_hasta date,
               decidido_en timestamptz, decidido_por text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
  SELECT p.id, p.tenant_id, t.nombre, t.slug::text, p.plan, p.precio_plan, p.importe, p.fecha_transferencia,
         p.comprobante_tipo, p.comprobante_nombre, octet_length(p.comprobante), p.nota, p.autor_nombre, p.creado_en,
         d.decision, d.motivo, d.periodo_desde, d.periodo_hasta, d.creado_en, d.autor_nombre
    FROM pagos_suscripcion p
    JOIN tenants t ON t.id = p.tenant_id
    LEFT JOIN LATERAL (SELECT * FROM pagos_suscripcion_decisiones x WHERE x.pago_id = p.id
                        ORDER BY x.creado_en DESC, x.id DESC LIMIT 1) d ON true
   ORDER BY p.creado_en DESC
$$;

CREATE FUNCTION app.plataforma_comprobante(p_pago uuid)
RETURNS TABLE (comprobante bytea, comprobante_tipo text, comprobante_nombre text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT comprobante, comprobante_tipo, comprobante_nombre FROM pagos_suscripcion WHERE id = p_pago $$;

-- Decidir sobre un pago. Confirmar cubre el período indicado y, si el comercio estaba en prueba, atrasado o suspendido,
-- lo deja activo (una baja no se reactiva sola). Rechazar o anular piden un motivo. Todo queda en la auditoría del comercio.
CREATE FUNCTION app.plataforma_decidir_pago(p_pago uuid, p_decision text, p_motivo text, p_desde date, p_hasta date, p_autor text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
DECLARE v_tenant uuid; v_actual text; v_estado text;
BEGIN
  SELECT p.tenant_id INTO v_tenant FROM pagos_suscripcion p WHERE p.id = p_pago;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'No existe el pago' USING ERRCODE = 'no_data_found'; END IF;
  PERFORM 1 FROM suscripciones s WHERE s.tenant_id = v_tenant FOR UPDATE;
  SELECT d.decision INTO v_actual FROM pagos_suscripcion_decisiones d WHERE d.pago_id = p_pago ORDER BY d.creado_en DESC, d.id DESC LIMIT 1;
  IF p_decision = 'anulado' AND v_actual IS DISTINCT FROM 'confirmado' THEN
    RAISE EXCEPTION 'Solo se puede anular un pago confirmado' USING ERRCODE = 'check_violation';
  END IF;
  IF p_decision IN ('confirmado','rechazado') AND v_actual = 'confirmado' THEN
    RAISE EXCEPTION 'El pago ya está confirmado: para cambiarlo, anulá la confirmación' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO pagos_suscripcion_decisiones (tenant_id, pago_id, decision, motivo, periodo_desde, periodo_hasta, autor_nombre)
    VALUES (v_tenant, p_pago, p_decision, nullif(btrim(coalesce(p_motivo, '')), ''),
            CASE WHEN p_decision = 'confirmado' THEN p_desde END, CASE WHEN p_decision = 'confirmado' THEN p_hasta END, p_autor);
  INSERT INTO auditoria (tenant_id, usuario_id, accion, entidad, entidad_id, despues)
    VALUES (v_tenant, NULL, p_decision, 'pago_suscripcion', p_pago::text,
            jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'motivo', p_motivo, 'autor', p_autor, 'plataforma', true));
  IF p_decision = 'confirmado' THEN
    UPDATE tenants SET estado = 'activo' WHERE id = v_tenant AND estado IN ('prueba','atrasado','suspendido')
      RETURNING estado INTO v_estado;
    IF FOUND THEN
      INSERT INTO auditoria (tenant_id, usuario_id, accion, entidad, entidad_id, despues)
        VALUES (v_tenant, NULL, 'cambiar_estado', 'comercio', v_tenant::text, jsonb_build_object('estado', 'activo', 'motivo', 'pago confirmado', 'autor', p_autor, 'plataforma', true));
    END IF;
  END IF;
END
$$;

-- Pone al día el estado de los comercios según su suscripción, con la fecha de hoy en Argentina:
--   vencido sin pago confirmado (prueba o activo) → atrasado;  atrasado que volvió a estar cubierto → activo.
-- Nunca suspende ni da de baja: eso lo hace el dueño a mano. Los «sin cargo» que estén atrasados vuelven a activo.
-- Devuelve cuántos cambió.
CREATE FUNCTION app.plataforma_sincronizar_estados()
RETURNS int
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$
DECLARE r record; n int := 0; v_nuevo text;
BEGIN
  FOR r IN SELECT t.id, t.estado, e.sin_cargo, e.dias_atraso, e.pagado_hasta
             FROM tenants t CROSS JOIN LATERAL app.suscripcion_estado(t.id) e
            WHERE t.estado IN ('prueba','activo','atrasado')
  LOOP
    v_nuevo := CASE
      WHEN r.sin_cargo OR r.dias_atraso = 0 THEN (CASE WHEN r.estado = 'atrasado' THEN 'activo' ELSE r.estado END)
      ELSE 'atrasado' END;
    IF v_nuevo <> r.estado THEN
      UPDATE tenants SET estado = v_nuevo WHERE id = r.id;
      INSERT INTO auditoria (tenant_id, usuario_id, accion, entidad, entidad_id, despues)
        VALUES (r.id, NULL, 'cambiar_estado', 'comercio', r.id::text, jsonb_build_object('estado', v_nuevo, 'motivo', 'suscripción', 'plataforma', true));
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END
$$;

-- Correos de los administradores activos de un comercio (para los avisos de la suscripción).
CREATE FUNCTION app.plataforma_correos_admin(p_tenant uuid)
RETURNS TABLE (email text, nombre text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT u.email::text, u.nombre FROM usuarios u
    WHERE u.tenant_id = p_tenant AND u.activo AND u.rol = 'administrador' AND u.email IS NOT NULL ORDER BY u.creado_en $$;

CREATE FUNCTION app.plataforma_aviso_enviado(p_tenant uuid, p_tipo text, p_referencia date)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT EXISTS (SELECT 1 FROM avisos_suscripcion a WHERE a.tenant_id = p_tenant AND a.tipo = p_tipo
                    AND a.referencia = p_referencia AND a.resultado = 'enviado') $$;

CREATE FUNCTION app.plataforma_registrar_aviso(p_tenant uuid, p_tipo text, p_referencia date, p_resultado text)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ INSERT INTO avisos_suscripcion (tenant_id, tipo, referencia, resultado) VALUES (p_tenant, p_tipo, p_referencia, p_resultado)
   ON CONFLICT DO NOTHING $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'app.plataforma_cobro()', 'app.plataforma_guardar_cobro(numeric, numeric, int, text, text, text, text, text)',
    'app.plataforma_suscripciones()', 'app.plataforma_guardar_suscripcion(uuid, boolean, date, text)',
    'app.plataforma_pagos()', 'app.plataforma_comprobante(uuid)',
    'app.plataforma_decidir_pago(uuid, text, text, date, date, text)', 'app.plataforma_sincronizar_estados()',
    'app.plataforma_correos_admin(uuid)', 'app.plataforma_aviso_enviado(uuid, text, date)',
    'app.plataforma_registrar_aviso(uuid, text, date, text)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO plataforma_user', f);
  END LOOP;
END $$;

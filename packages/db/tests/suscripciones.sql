-- Cobro de suscripciones (D-107): aislamiento entre comercios, libros de solo agregar y funciones solo de la plataforma.
\set ON_ERROR_STOP on
BEGIN;

SELECT app.crear_comercio('susc-a-test', 'A Test', 'general', 'a@a.test', 'Ana', 'hash-a') AS a \gset
SELECT app.crear_comercio('susc-b-test', 'B Test', 'general', 'b@b.test', 'Beto', 'hash-b') AS b \gset

-- 1) Cada comercio nuevo tiene su suscripción con la prueba de los meses configurados.
DO $$ BEGIN
  IF (SELECT count(*) FROM suscripciones s JOIN tenants t ON t.id = s.tenant_id WHERE t.slug IN ('susc-a-test','susc-b-test')
       AND s.prueba_hasta = (app.hoy_ar() + interval '2 months')::date - 1 AND NOT s.sin_cargo) <> 2 THEN
    RAISE EXCEPTION 'falta la suscripción inicial';
  END IF;
END $$;

SET LOCAL ROLE app_user;
SELECT set_config('app.tenant_id', :'a', true);
INSERT INTO pagos_suscripcion (id, tenant_id, plan, precio_plan, importe, fecha_transferencia, comprobante, comprobante_tipo,
                               comprobante_nombre, terminos_version, autor_nombre)
  VALUES ('00000000-0000-4000-8000-0000000000c1', :'a', 'mensual', 35000, 35000, app.hoy_ar(), '\x89504e47', 'image/png', 'c.png', '2026-12-24', 'Ana');

-- 2) El comercio no cambia su suscripción, no decide sobre su pago, no edita ni borra el pago ni llama a la plataforma.
DO $$ BEGIN
  BEGIN UPDATE suscripciones SET sin_cargo = true; RAISE EXCEPTION 'el comercio se puso sin cargo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO pagos_suscripcion_decisiones (tenant_id, pago_id, decision, periodo_desde, periodo_hasta, autor_nombre)
      VALUES (app.tenant_id(), '00000000-0000-4000-8000-0000000000c1', 'confirmado', app.hoy_ar(), app.hoy_ar(), 'Ana');
    RAISE EXCEPTION 'el comercio confirmó su propio pago';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE pagos_suscripcion SET importe = 1; RAISE EXCEPTION 'se editó un pago';
  EXCEPTION WHEN insufficient_privilege OR restrict_violation THEN NULL; END;
  BEGIN PERFORM app.plataforma_decidir_pago('00000000-0000-4000-8000-0000000000c1', 'confirmado', NULL, app.hoy_ar(), app.hoy_ar(), 'x');
    RAISE EXCEPTION 'app_user llamó a decidir pago';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM app.plataforma_suscripciones(); RAISE EXCEPTION 'app_user leyó las suscripciones';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM app.suscripcion_estado(app.tenant_id()); RAISE EXCEPTION 'app_user llamó a suscripcion_estado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM plataforma_cobro; RAISE EXCEPTION 'app_user leyó la configuración directo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF (SELECT pendientes FROM app.mi_suscripcion()) <> 1 THEN RAISE EXCEPTION 'A no ve su pago pendiente'; END IF;
END $$;

-- 3) B no ve el pago de A, y su propia suscripción es la suya.
SELECT set_config('app.tenant_id', :'b', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM pagos_suscripcion) <> 0 THEN RAISE EXCEPTION 'B ve los pagos de A'; END IF;
  IF (SELECT count(*) FROM suscripciones) <> 1 THEN RAISE EXCEPTION 'B ve otras suscripciones'; END IF;
  IF (SELECT pendientes FROM app.mi_suscripcion()) <> 0 THEN RAISE EXCEPTION 'B ve pendientes de A'; END IF;
END $$;

-- 4) La plataforma confirma y el comercio queda activo y cubierto; plataforma_user no lee tablas directo.
RESET ROLE;
SET LOCAL ROLE plataforma_user;
SELECT set_config('app.tenant_id', '', true);
DO $$ BEGIN
  BEGIN PERFORM count(*) FROM pagos_suscripcion; RAISE EXCEPTION 'plataforma_user leyó una tabla directamente';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM app.plataforma_decidir_pago('00000000-0000-4000-8000-0000000000c1', 'confirmado', NULL, app.hoy_ar(), (app.hoy_ar() + interval '1 month')::date - 1, 'Dueño');
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT estado FROM tenants WHERE slug = 'susc-a-test') <> 'activo' THEN RAISE EXCEPTION 'A no quedó activo'; END IF;
  IF (SELECT count(*) FROM pagos_suscripcion_decisiones WHERE pago_id = '00000000-0000-4000-8000-0000000000c1') <> 1 THEN RAISE EXCEPTION 'falta la decisión'; END IF;
END $$;

ROLLBACK;

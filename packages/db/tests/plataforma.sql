-- Panel de la plataforma, consultas y comunicados (D-105): aislamiento entre comercios y rol aparte para la plataforma.
\set ON_ERROR_STOP on
BEGIN;

SELECT app.crear_comercio('plat-a-test', 'A Test', 'general', 'a@a.test', 'Ana', 'hash-a') AS a \gset
SELECT app.crear_comercio('plat-b-test', 'B Test', 'general', 'b@b.test', 'Beto', 'hash-b') AS b \gset
SELECT set_config('test.a', :'a', false), set_config('test.b', :'b', false);

SET LOCAL ROLE app_user;

-- 1) El comercio A crea una consulta con su mensaje; B no la ve.
SELECT set_config('app.tenant_id', :'a', true);
INSERT INTO consultas (id, tenant_id, autor_nombre, asunto) VALUES ('00000000-0000-4000-8000-0000000000a1', :'a', 'Ana', 'No me anda la caja');
INSERT INTO consulta_mensajes (tenant_id, consulta_id, autor_nombre, texto) VALUES (:'a', '00000000-0000-4000-8000-0000000000a1', 'Ana', 'Ayuda');

-- 2) El comercio no puede escribir como la plataforma, ni editar o borrar mensajes.
DO $$ BEGIN
  BEGIN
    INSERT INTO consulta_mensajes (tenant_id, consulta_id, de_plataforma, autor_nombre, texto)
      VALUES (app.tenant_id(), '00000000-0000-4000-8000-0000000000a1', true, 'Falso', 'Soy soporte');
    RAISE EXCEPTION 'el comercio escribió como la plataforma';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE consulta_mensajes SET texto = 'otro';
    RAISE EXCEPTION 'se pudo editar un mensaje';
  EXCEPTION WHEN insufficient_privilege OR restrict_violation THEN NULL; END;
END $$;

-- 3) app_user no puede llamar a las funciones de la plataforma.
DO $$ BEGIN
  BEGIN
    PERFORM * FROM app.plataforma_comercios();
    RAISE EXCEPTION 'app_user pudo leer el panel de la plataforma';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM app.plataforma_publicar('novedad', 'x', 'y', NULL, 'z');
    RAISE EXCEPTION 'app_user pudo publicar un comunicado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO comunicados (titulo, cuerpo, autor_nombre) VALUES ('x', 'y', 'z');
    RAISE EXCEPTION 'app_user pudo insertar un comunicado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SELECT set_config('app.tenant_id', :'b', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM consultas) <> 0 THEN RAISE EXCEPTION 'B ve las consultas de A'; END IF;
  IF (SELECT count(*) FROM consulta_mensajes) <> 0 THEN RAISE EXCEPTION 'B ve los mensajes de A'; END IF;
END $$;

-- 4) La plataforma ve los comercios, la consulta, responde y publica.
RESET ROLE;
SET LOCAL ROLE plataforma_user;
SELECT set_config('app.tenant_id', '', true);
DO $$ BEGIN
  BEGIN
    PERFORM count(*) FROM tenants;
    RAISE EXCEPTION 'plataforma_user leyó una tabla directamente';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF (SELECT count(*) FROM app.plataforma_comercios() WHERE slug IN ('plat-a-test','plat-b-test')) <> 2 THEN RAISE EXCEPTION 'faltan comercios'; END IF;
  IF (SELECT consultas_abiertas FROM app.plataforma_comercios() WHERE slug = 'plat-a-test') <> 1 THEN RAISE EXCEPTION 'consulta abierta de A'; END IF;
  IF (SELECT registros FROM app.plataforma_datos() WHERE tenant_id = current_setting('test.a')::uuid) < 4 THEN RAISE EXCEPTION 'datos de A'; END IF;
  IF (SELECT sin_leer FROM app.plataforma_consultas() WHERE slug = 'plat-a-test') <> 1 THEN RAISE EXCEPTION 'sin leer debería ser 1'; END IF;
  PERFORM * FROM app.plataforma_mensajes('00000000-0000-4000-8000-0000000000a1');
  IF (SELECT sin_leer FROM app.plataforma_consultas() WHERE slug = 'plat-a-test') <> 0 THEN RAISE EXCEPTION 'leída: sin leer debería ser 0'; END IF;
  PERFORM app.plataforma_responder('00000000-0000-4000-8000-0000000000a1', 'Soporte', 'Ya lo miramos');
  PERFORM app.plataforma_publicar('importante', 'General', 'Para todos', NULL, 'Soporte');
  PERFORM app.plataforma_publicar('novedad', 'Solo B', 'Para B', current_setting('test.b')::uuid, 'Soporte');
END $$;

-- 5) A ve la respuesta y solo el comunicado general; B ve el general y el suyo.
RESET ROLE;
SET LOCAL ROLE app_user;
SELECT set_config('app.tenant_id', :'a', true);
DO $$ BEGIN
  IF (SELECT estado FROM consultas) <> 'respondida' THEN RAISE EXCEPTION 'la consulta debería estar respondida'; END IF;
  IF (SELECT count(*) FROM consulta_mensajes WHERE de_plataforma) <> 1 THEN RAISE EXCEPTION 'A no ve la respuesta'; END IF;
  IF (SELECT count(*) FROM auditoria WHERE entidad = 'consulta' AND accion = 'responder') <> 1 THEN RAISE EXCEPTION 'falta la auditoría de la respuesta'; END IF;
  IF (SELECT count(*) FROM comunicados WHERE titulo IN ('General','Solo B')) <> 1 THEN RAISE EXCEPTION 'A debería ver 1 comunicado'; END IF;
END $$;
SELECT set_config('app.tenant_id', :'b', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM comunicados WHERE titulo IN ('General','Solo B')) <> 2 THEN RAISE EXCEPTION 'B debería ver 2 comunicados'; END IF;
END $$;

-- 6) Sin comercio fijado no se ve ningún comunicado.
SELECT set_config('app.tenant_id', '', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM comunicados) <> 0 THEN RAISE EXCEPTION 'sin comercio se ven comunicados'; END IF;
END $$;

ROLLBACK;  -- los tests no dejan datos

-- Estado de los comercios y ficha (D-106): solo la plataforma, y suspender corta las sesiones.
\set ON_ERROR_STOP on
BEGIN;
SELECT app.crear_comercio('plat-c-test', 'C Test', 'general', 'c@c.test', 'Caro', 'hash-c') AS c \gset
SELECT set_config('test.c', :'c', false);
INSERT INTO sesiones (tenant_id, usuario_id, token_hash, expira_en)
  SELECT id_t, id_u, 'hash-sesion-c', now() + interval '1 day' FROM (SELECT tenant_id AS id_t, id AS id_u FROM usuarios WHERE tenant_id = :'c') x;

SET LOCAL ROLE app_user;
SELECT set_config('app.tenant_id', :'c', true);
DO $$ BEGIN
  BEGIN
    PERFORM app.plataforma_estado_comercio(app.tenant_id(), 'activo', 'yo');
    RAISE EXCEPTION 'app_user pudo cambiar el estado de un comercio';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM * FROM app.plataforma_usuarios(app.tenant_id());
    RAISE EXCEPTION 'app_user pudo leer la ficha de la plataforma';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE tenants SET estado = 'activo';
    RAISE EXCEPTION 'el comercio se cambió el estado solo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE tenants SET nombre = 'C Test SA';  -- el nombre sí (Ajustes → Empresa)
END $$;

RESET ROLE;
SET LOCAL ROLE plataforma_user;
DO $$ BEGIN
  PERFORM app.plataforma_estado_comercio(current_setting('test.c')::uuid, 'suspendido', 'Soporte');
  IF (SELECT estado FROM app.plataforma_comercios() WHERE slug = 'plat-c-test') <> 'suspendido' THEN RAISE EXCEPTION 'no quedó suspendido'; END IF;
  IF (SELECT count(*) FROM app.plataforma_usuarios(current_setting('test.c')::uuid)) <> 1 THEN RAISE EXCEPTION 'usuarios'; END IF;
  IF (SELECT count(*) FROM app.plataforma_movimiento_mensual(current_setting('test.c')::uuid)) <> 12 THEN RAISE EXCEPTION 'doce meses'; END IF;
  BEGIN
    PERFORM app.plataforma_estado_comercio(current_setting('test.c')::uuid, 'borrado', 'Soporte');
    RAISE EXCEPTION 'aceptó un estado inválido';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Estado inválido' THEN RAISE; END IF;
  END;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM sesiones WHERE tenant_id = current_setting('test.c')::uuid) <> 0 THEN RAISE EXCEPTION 'suspender no cortó las sesiones'; END IF;
  IF (SELECT count(*) FROM auditoria WHERE tenant_id = current_setting('test.c')::uuid AND accion = 'cambiar_estado') <> 1 THEN RAISE EXCEPTION 'falta la auditoría'; END IF;
END $$;
ROLLBACK;

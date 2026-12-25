-- Precios para la página principal (D-108): app_user los lee sin sesión, pero solo precios y meses, nunca la cuenta.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE app_user;
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM app.precios_publicos();
  IF r.precio_mensual IS NULL OR r.precio_anual IS NULL OR r.meses_prueba IS NULL THEN RAISE EXCEPTION 'faltan los precios'; END IF;
  IF to_jsonb(r) ?| array['alias', 'cbu', 'titular', 'banco', 'cuit'] THEN RAISE EXCEPTION 'la función expone la cuenta'; END IF;
  BEGIN PERFORM * FROM plataforma_cobro; RAISE EXCEPTION 'app_user leyó la configuración directo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;

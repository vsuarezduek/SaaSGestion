-- 0051 · Precios de la suscripción para la página principal (D-108). Aditiva.
--
-- La página pública muestra el precio mensual, el anual y los meses de prueba que el dueño carga en Plataforma → Pagos
-- (D-107), sin esconderlos detrás de un formulario. Esta función devuelve solo esos tres datos: nunca la cuenta para
-- transferir ni nada de un comercio. Se llama antes de que exista una sesión, como app.meses_prueba().
CREATE FUNCTION app.precios_publicos()
RETURNS TABLE (precio_mensual numeric, precio_anual numeric, meses_prueba int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS
$$ SELECT precio_mensual, precio_anual, meses_prueba FROM plataforma_cobro WHERE id $$;
REVOKE ALL ON FUNCTION app.precios_publicos() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.precios_publicos() TO app_user;

-- 0037 · Datos del emisor que pide el comprobante electrónico impreso (RG 1415, D-065). Aditiva.
-- Ingresos brutos es provincial (ARCA no lo informa): vacío se muestra el CUIT, que es lo habitual en muchas provincias.
ALTER TABLE empresa ADD COLUMN ingresos_brutos text CHECK (ingresos_brutos IS NULL OR length(ingresos_brutos) <= 40);
ALTER TABLE empresa ADD COLUMN inicio_actividades date CHECK (inicio_actividades IS NULL OR inicio_actividades >= DATE '1900-01-01');

import Link from 'next/link';
import type { CSSProperties } from 'react';
import { comercioPorSlug } from '../../../lib/auth.ts';
import { boton, botonSecundario, pagina, tarjeta } from '../../../lib/estilos.ts';
import { sesionObligatoria } from '../../../lib/sesion.ts';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

const enlace: CSSProperties = { ...boton, textDecoration: 'none', display: 'inline-block' };
const enlaceSec: CSSProperties = { ...botonSecundario, textDecoration: 'none', display: 'inline-block' };
const vinculo: CSSProperties = { color: '#1c9764', fontWeight: 600 };
const paso: CSSProperties = { display: 'flex', gap: 12, alignItems: 'baseline', padding: '8px 0', borderBottom: '1px solid #d3e6de' };

/** Primera pantalla después de crear un comercio de prueba (D-060): el identificador para ingresar y por dónde empezar. */
export default async function Bienvenida({ searchParams }: { searchParams: Promise<{ comercio?: string }> }) {
  const s = await sesionObligatoria();
  const pedido = (await searchParams).comercio ?? '';
  // Solo se muestra el identificador si es el del comercio de la sesión.
  const propio = pedido && (await comercioPorSlug(pedido))?.id === s.tenantId ? pedido.trim().toLowerCase() : null;
  return (
    <main style={{ ...pagina, maxWidth: 640 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>¡Listo, {s.nombre.split(' ')[0]}!</h1>
      <p>Tu comercio ya está creado y en período de prueba. Configuralo a tu gusto: nada de lo que cargues ahora es definitivo.</p>
      {propio ? (
        <div style={{ ...tarjeta, background: '#d9f1f2', borderColor: '#b5e0e2' }}>
          Para volver a ingresar vas a usar el identificador <b style={{ fontSize: 18 }}>{propio}</b>, tu correo y tu contraseña. Anotalo.
        </div>
      ) : null}
      <div style={tarjeta}>
        <b>Por dónde empezar</b>
        <p style={{ margin: '6px 0 4px', color: '#3d5a4f' }}>
          Ya te dejamos dos cajas abiertas (Efectivo y Banco) y los medios de pago Efectivo, Transferencia, Débito y Crédito, para que puedas hacer tu primera venta. Cambialos cuando quieras en Ajustes.
        </p>
        <div style={paso}><span>1.</span><span><Link href="/productos" style={vinculo}>Productos</Link>: cargalos uno por uno o importalos desde una planilla (Ajustes → Importar).</span></div>
        <div style={paso}><span>2.</span><span><Link href="/ventas" style={vinculo}>Ventas</Link>: hacé una venta de prueba y mirá cómo queda en la caja y en el Inicio.</span></div>
        <div style={paso}><span>3.</span><span><Link href="/clientes" style={vinculo}>Clientes</Link> y <Link href="/proveedores" style={vinculo}>proveedores</Link>, con sus saldos iniciales.</span></div>
        <div style={paso}><span>4.</span><span><Link href="/ajustes" style={vinculo}>Ajustes</Link>: datos de la empresa y logo, cajas, medios de pago y rubros.</span></div>
        <div style={{ ...paso, borderBottom: 0 }}><span>5.</span><span>Sumá a tu equipo desde Ajustes → Usuarios, con los permisos de cada uno.</span></div>
      </div>
      <p style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Link href="/ajustes" style={enlace}>Empezar a configurar</Link>
        <Link href="/panel" style={enlaceSec}>Ir al inicio</Link>
      </p>
    </main>
  );
}

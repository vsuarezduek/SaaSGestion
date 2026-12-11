import { nombreTipo, obtenerArca } from '../../../../lib/arca.ts';
import { aviso, tarjeta } from '../../../../lib/estilos.ts';
import { exigir } from '../../../../lib/permisos.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import FormArca from './FormArca.tsx';

export const dynamic = 'force-dynamic';

const formatoCuit = (c: string) => `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}`;
const paso = { fontSize: 14, margin: '6px 0 0', lineHeight: 1.5 } as const;

export default async function Arca() {
  const s = await sesionObligatoria();
  exigir(s, 'ajustes');
  const a = await obtenerArca(s);
  const c = a.conexion;
  const estado = !c ? null
    : c.estado === 'conectado' ? { texto: 'Conectado', color: '#1c9764', fondo: '#e3f4ec' }
      : c.estado === 'error' ? { texto: 'Con problemas', color: '#b4571a', fondo: '#fbeae0' }
        : { texto: 'Falta verificar', color: '#1b5f63', fondo: '#d9f1f2' };
  const cuitSaas = a.cuitPlataforma ? formatoCuit(a.cuitPlataforma) : null;
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia, serif' }}>Facturación electrónica (ARCA)</h1>
      <p style={{ fontSize: 14 }}>
        Para emitir facturas con CAE desde el gestor, autorizás a SaaS Gestión a facturar a tu nombre y le asignás un punto de venta propio.
        No hace falta que generes certificados ni nos des tu clave fiscal: lo hacés una vez en la página de ARCA y podés revocarlo cuando quieras.
      </p>
      {a.ambiente === 'homologacion' && (
        <div style={aviso}>Este es un entorno de prueba: se consulta el ARCA de homologación, que no ve tus delegaciones ni tus puntos de venta reales.</div>
      )}
      {!a.disponible && (
        <div style={{ ...aviso, background: '#fbeae0', color: '#b4571a' }}>
          La facturación con ARCA todavía no está habilitada en esta instalación. Podés dejar cargados tus datos; la verificación se habilita cuando esté el certificado de SaaS Gestión.
        </div>
      )}

      <div style={tarjeta}>
        <b>1. Autorizá a SaaS Gestión en ARCA</b>
        <p style={paso}>Entrá a <a href="https://www.arca.gob.ar" target="_blank" rel="noreferrer" style={{ color: '#1c9764' }}>ARCA</a> con la clave fiscal (nivel 3) del CUIT que factura y abrí el servicio <b>Administrador de Relaciones de Clave Fiscal</b>.</p>
        <p style={paso}>Elegí <b>Nueva relación</b> → <b>Buscar</b> → <b>ARCA</b> → <b>WebServices</b> → <b>Facturación Electrónica</b>.</p>
        <p style={paso}>En <b>Representante</b> buscá el CUIT {cuitSaas ? <b>{cuitSaas}</b> : 'de SaaS Gestión'} (SaaS Gestión) y confirmá. La relación tiene que quedar <b>aceptada</b>.</p>
      </div>

      <div style={tarjeta}>
        <b>2. Creá un punto de venta para el gestor</b>
        <p style={paso}>En ARCA abrí <b>Administración de puntos de venta y domicilios</b>, elegí tu empresa y <b>Agregar</b>.</p>
        <p style={paso}>Usá un número que no uses en otro lado (por ejemplo, el siguiente libre) y en <b>Sistema</b> elegí:</p>
        <ul style={{ fontSize: 14, margin: '4px 0 0' }}>
          <li>Responsable inscripto: <b>RECE para aplicativo y web services</b>.</li>
          <li>Monotributo: <b>Factura Electrónica – Monotributo – Web Services</b>.</li>
        </ul>
        <p style={paso}>Elegí el domicilio y confirmá. Ese punto de venta queda solo para el gestor: cada uno lleva su propia numeración.</p>
      </div>

      <div style={tarjeta}>
        <b>3. Cargá tus datos y verificá</b>
        {c && estado && (
          <p style={{ fontSize: 14 }}>
            Estado: <span style={{ color: estado.color, background: estado.fondo, borderRadius: 6, padding: '2px 8px', fontWeight: 600 }}>{estado.texto}</span>
            {c.verificadoEn && <> · última verificación {c.verificadoEn.toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' })}{c.ambiente === 'homologacion' ? ' (prueba)' : ''}</>}
            {c.detalle && <><br />{c.detalle}</>}
          </p>
        )}
        {c?.ultimos && (
          <p style={{ fontSize: 13, color: '#5c6d66' }}>
            Último número autorizado en el punto de venta {c.puntoVenta}: {Object.entries(c.ultimos).map(([t, n]) => `${nombreTipo(t)} ${n}`).join(' · ')}.
          </p>
        )}
        <FormArca cuit={c?.cuit ?? a.cuitEmpresa ?? ''} puntoVenta={c?.puntoVenta ?? null} puedeVerificar={a.disponible && Boolean(c)} />
        <p style={{ fontSize: 12, color: '#5c6d66' }}>
          Con la conexión verificada, las facturas y notas de crédito se emiten solas en ARCA al cerrarlas y salen con CAE y QR en el comprobante.
          Si ARCA rechaza alguna, se ve en la venta con el motivo y se puede reintentar. Los remitos y las ventas sin comprobante no se informan.
          El tipo de factura (A y B, o C) sale de la condición fiscal cargada en Ajustes → Empresa y marca.
        </p>
      </div>
    </main>
  );
}

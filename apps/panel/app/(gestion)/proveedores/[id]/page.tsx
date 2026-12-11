import Link from 'next/link';
import { notFound } from 'next/navigation';
import { boton, botonSecundario, tarjeta } from '../../../../lib/estilos.ts';
import { listarProductos } from '../../../../lib/catalogo.ts';
import { listarCajas } from '../../../../lib/cajas.ts';
import { perfilDe } from '../../../../lib/informes.ts';
import { categoriasDeProveedor, movimientosDe, obtenerProveedor } from '../../../../lib/personas.ts';
import { resumenRevendedor } from '../../../../lib/revendedores.ts';
import { sesionObligatoria } from '../../../../lib/sesion.ts';
import { aCentavos, formatearCantidad, formatearPesos } from '../../../../../../packages/dominio/src/index.ts';
import { fechaCorta, TarjetasPerfil, TopProductos } from '../../PerfilPersona.tsx';
import CuentaCorriente from '../../CuentaCorriente.tsx';
import FichaPersona from '../../FichaPersona.tsx';
import Comentarios from '../../Comentarios.tsx';
import { listarComprasAbiertasDeProveedor } from '../../../../lib/comprasAbiertas.ts';
import DescartarCompraAbierta from '../../compras/DescartarCompraAbierta.tsx';
import { listarComentarios } from '../../../../lib/comentarios.ts';
import { Seccion } from '../../Orden.tsx';

export const dynamic = 'force-dynamic';

const fechaHora = (d: Date) => d.toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

const CONDICION: Record<string, string> = { consumidor_final: 'Consumidor final', responsable_inscripto: 'Responsable inscripto', monotributo: 'Monotributo', exento: 'Exento' };
const igual = { fontSize: 14, fontFamily: 'inherit', textDecoration: 'none' } as const;
const enlace = { ...botonSecundario, ...igual };
const gris = { fontSize: 12, color: '#5c6d66' } as const;

/**
 * Ficha del proveedor en el orden del perfil del prototipo: datos (lectura, «Editar» en el lugar) con los botones,
 * tarjetas de totales, «Productos del proveedor» desplegable, historial de la cuenta corriente y top 5 productos.
 */
export default async function FichaProveedor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ abrir?: string }> }) {
  const { id } = await params;
  const { abrir } = await searchParams;
  const s = await sesionObligatoria();
  const [p, cats, movs, cajas, prods, perfil] = await Promise.all([obtenerProveedor(s, id), categoriasDeProveedor(s), movimientosDe(s, { proveedor: id }), listarCajas(s), listarProductos(s, { proveedorId: id, limite: 200 }), perfilDe(s, 'proveedor', id)]);
  const [comentarios, comprasAbiertas] = await Promise.all([listarComentarios(s, 'proveedor', id), listarComprasAbiertasDeProveedor(s, id).catch(() => [])]);
  if (!p || !perfil) notFound();
  const reventa = p.esRevendedor ? await resumenRevendedor(s, p.id) : null;
  const saldo = aCentavos(p.saldo);
  const saldoTexto = formatearPesos(saldo) + (Math.abs(saldo) < 100 ? '' : saldo > 0 ? ' (le debemos)' : ' (a nuestro favor)');
  const cajasPago = cajas.filter((k) => k.abierta).map((k) => ({ id: k.id, nombre: k.nombre }));
  const grupos = [
    { titulo: 'Datos del proveedor', filas: [['Contacto', p.contacto ?? ''], ['Teléfono', p.telefono ?? ''], ['Mail', p.email ?? ''], ['Domicilio', p.domicilio ?? ''], ['Localidad', p.localidad ?? ''], ['CUIT', p.cuit ?? ''], ['Condición de IVA', p.condicionIva ? CONDICION[p.condicionIva] ?? p.condicionIva : '']] as [string, string][] },
    { titulo: 'Clasificación', filas: [['Categoría', p.categoria ?? ''], ...(p.esRevendedor ? [['Revendedor', `Sí · ${p.comisionRevendedorPct}% de comisión`]] : [])] as [string, string][] },
    { titulo: 'Actividad', filas: [['Proveedor desde', fechaCorta(perfil.desde)], ['Última compra nuestra', fechaCorta(perfil.ultima)], ['Compras realizadas', String(perfil.operaciones)], ['Saldo con el proveedor', saldoTexto]] as [string, string][] },
  ];
  return (
    <main style={{ maxWidth: 800, margin: '0 auto', padding: 24 }}>
      <Link href="/proveedores" style={{ color: '#1c9764', fontSize: 13 }}>← Proveedores</Link>
      <div style={{ marginTop: 10 }} />
      <FichaPersona
        tipo="proveedor" categoriasProveedor={cats} grupos={grupos}
        persona={{ id: p.id, nombre: p.nombre, telefono: p.telefono ?? '', email: p.email ?? '', domicilio: p.domicilio ?? '', localidad: p.localidad ?? '', cuit: p.cuit ?? '', condicionIva: p.condicionIva ?? '', categoriaId: '', contacto: p.contacto ?? '', categoria: p.categoria ?? '', activo: p.activo, esConsumidorFinal: false, esRevendedor: p.esRevendedor, comisionRevendedorPct: String(p.comisionRevendedorPct) }}
      >
        {p.activo && <Link href={`/compras/nueva?proveedor=${p.id}`} style={{ ...boton, ...igual }}>+ Compra</Link>}
        {p.activo && <Link href={`/compras/nota-de-credito/nueva?proveedor=${p.id}`} style={enlace}>+ Nota de crédito</Link>}
        {cajasPago.length > 0 && <Link href={`/proveedores/${p.id}?abrir=orden#cc`} style={enlace}>+ Orden de pago</Link>}
        {p.activo && <Link href={`/compras/nueva?proveedor=${p.id}&faltantes=proveedor`} style={enlace}>Cargar compra de faltantes</Link>}
      </FichaPersona>
      {comprasAbiertas.length > 0 && (
        <div style={{ ...tarjeta, borderColor: '#f0c36b', background: '#fffaf0' }}>
          <b>Compras abiertas ({comprasAbiertas.length})</b>
          {comprasAbiertas.map((a) => (
            <div key={a.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 0' }}>
              <span style={{ flex: '1 1 200px' }}>{a.renglones} ítem{a.renglones === 1 ? '' : 's'} · {formatearPesos(aCentavos(a.total))}
                <div style={gris}>Cargada por {a.creadaPor ?? '—'} · {fechaHora(a.modificadoEn)}</div></span>
              <Link href={`/compras/nueva?abierta=${a.id}`} style={{ ...boton, textDecoration: 'none' }}>Continuar</Link>
              <DescartarCompraAbierta id={a.id} />
            </div>
          ))}
        </div>
      )}
      <TarjetasPerfil tipo="proveedor" p={perfil} saldo={formatearPesos(saldo)} debe={saldo > 0} />
      {reventa && (
        <Seccion titulo={`Revendedor · ${reventa.ventas.length} ventas`} estilo={tarjeta}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 10 }}>
            {([['Vendido sin IVA', reventa.vendidoSinIva], ['Comisión generada', reventa.generada], ['Pendiente de acreditar', reventa.pendiente], ['Pagado', reventa.pagado], ['Saldo (le debemos)', reventa.saldo]] as [string, string][]).map(([t, v]) => (
              <div key={t} style={{ border: '1px solid #d3e6de', borderRadius: 8, padding: '8px 10px' }}><div style={gris}>{t}</div><b>{formatearPesos(aCentavos(v))}</b></div>
            ))}
          </div>
          {reventa.ventas.slice(0, 50).map((v) => (
            <Link key={v.id} href={`/ventas/${v.id}`} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '7px 4px', borderBottom: '1px solid #d3e6de', fontSize: 14, color: 'inherit', textDecoration: 'none' }}>
              <span style={{ flex: 1 }}><span style={{ color: '#1c9764' }}>Venta N° {v.numero}</span> · {v.cliente}
                <div style={gris}>{fechaCorta(v.fecha)} · {formatearPesos(aCentavos(v.baseImponible))} {v.base === 'con_iva' ? 'con' : 'sin'} IVA · {Number(v.pct)}%{v.pendiente !== '0.00' ? ` · pendiente ${formatearPesos(aCentavos(v.pendiente))}` : ''}</div>
              </span>
              <b>{formatearPesos(aCentavos(v.generada))}</b>
            </Link>
          ))}
          {reventa.ventas.length === 0 && <div style={gris}>Todavía no hay ventas de este revendedor. Se eligen al cargar la venta.</div>}
          <div style={{ marginTop: 8, fontSize: 13 }}>
            <a href={`/proveedores/${p.id}/comisiones`} style={{ color: '#1c9764' }}>Descargar comisiones (CSV)</a>
            {' · '}La comisión se paga con <b>+ Orden de pago</b>. Lo pendiente se acredita a medida que el cliente paga con recibos imputados a la venta.
          </div>
        </Seccion>
      )}
      <Seccion titulo={`Productos del proveedor (${prods.total})`} estilo={tarjeta}>
        {prods.filas.map((f) => (
          <Link key={f.id} href={`/productos/${f.id}`} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '7px 4px', borderBottom: '1px solid #d3e6de', fontSize: 14, color: 'inherit', textDecoration: 'none' }}>
            <span style={{ flex: 1 }}><span style={{ color: '#1c9764' }}>{f.nombre}</span><div style={gris}>stock {formatearCantidad(f.stock)} · mín. {formatearCantidad(f.stockMinimo)}</div></span>
            <b>{formatearPesos(aCentavos(f.costo))}</b>
          </Link>
        ))}
        {prods.filas.length === 0 && <div style={gris}>Ningún producto tiene a este proveedor. Elegilo en la ficha de cada producto.</div>}
        <div style={{ marginTop: 8, fontSize: 13 }}><Link href={`/productos?proveedor=${p.id}&listado=1`} style={{ color: '#1c9764' }}>Ver en Productos</Link> · <Link href="/ajustes/masiva" style={{ color: '#1c9764' }}>Modificar costos masivamente</Link></div>
      </Seccion>
      <CuentaCorriente
        key={abrir ?? ''}
        tipo="proveedor" id={p.id} saldo={formatearPesos(saldo)} puedeOperar abrir={abrir === 'orden' ? 'orden' : null}
        filas={movs.map((m) => ({ id: m.id, fecha: m.creadoEn.toLocaleString('es-AR', { hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' }), tipo: m.tipo, importe: formatearPesos(aCentavos(m.importe)), importeCrudo: m.importe.replace('-', ''), concepto: m.concepto ?? '', revertido: m.revertido, usuario: m.usuario ?? '', saldo: formatearPesos(aCentavos(m.saldo)), ventaId: m.ventaId, reciboId: m.reciboId, devolucionId: m.devolucionId, compraId: m.compraId, ordenPagoId: m.ordenPagoId, notaCreditoCompraId: m.notaCreditoCompraId }))}
        cajasPago={cajasPago}
      />
      <Comentarios tipo="proveedor" personaId={id} filas={comentarios.map((k) => ({ id: k.id, texto: k.texto, usuario: k.usuario ?? '', fecha: fechaHora(k.creadoEn), editado: k.editadoEn ? `${fechaHora(k.editadoEn)}${k.editadoPor ? ` por ${k.editadoPor}` : ''}` : null }))} />
      <TopProductos tipo="proveedor" p={perfil} />
    </main>
  );
}

'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition, type KeyboardEvent } from 'react';
import { aCentavos, calcularVenta, comisionDeCobro, deCentavos, formatearCantidad, formatearPesos, muestraIvaDetallado, normalizarCantidad, normalizarImporte } from '../../../../../../packages/dominio/src/index.ts';
import { ETIQUETAS_COMPROBANTE } from '../../../../lib/etiquetas.ts';
import { boton, botonSecundario, campo, error as estiloError, etiqueta, tarjeta } from '../../../../lib/estilos.ts';
import type { Borrador } from '../../../../lib/validacion.ts';
import ModalNuevoCliente from '../../ModalNuevoCliente.tsx';
import Emergente from '../../Emergente.tsx';
import type { ProductoFrecuente } from '../../../../lib/ventas.ts';
import { buscarClientesAccion, buscarProductosAccion, cerrarVentaAccion, productosFrecuentesAccion, descartarAbiertaAccion, guardarAbiertaAccion } from '../acciones.ts';

interface Cliente { id: string; nombre: string; saldo: string; listaId: string | null; descuento: number; cuentaCorriente: boolean; esConsumidorFinal: boolean; categoria?: string | null; permiteRevendedor?: boolean }
interface Producto { id: string; nombre: string; codigo: string | null; unidad: string; precio: string; iva: number; stock: string }
interface Renglon { clave: number; productoId: string | null; descripcion: string; cantidad: string; precio: string; descuentoPct: string; iva: number; stock: string | null }
interface Props {
  listas: { id: string; nombre: string }[];
  medios: { id: string; nombre: string; comisionPct: number; ivaComision: number; cajaIds: string[] }[];
  cajas: { id: string; nombre: string }[];
  /** Categorías para dar de alta un cliente en la ventana emergente. */
  categorias: { id: string; nombre: string }[];
  clienteInicial: Cliente;
  /** Tipo de comprobante elegido desde el buscador de Ventas. */
  comprobanteInicial?: string;
  /** Se eligió «dejar en cuenta corriente» desde el buscador de Ventas (solo llega si el cliente la tiene habilitada). */
  enCuentaCorrienteInicial?: boolean;
  /** Venta abierta que se está retomando (si la hay). */
  abierta?: { id: string; version: number; datos: Borrador } | null;
  /** Venta cerrada que se está corrigiendo: al cerrar, esa se anula y la nueva la reemplaza. */
  edicion?: { ventaId: string; numero: number; datos: Borrador } | null;
  /** Comprobantes que puede emitir el comercio según su condición fiscal (D-043): Factura A/B si discrimina IVA, Factura C si no. */
  comprobantes: string[];
  /** Revendedores activos (D-047), con el % de su ficha, y sobre qué se calcula la comisión. */
  revendedores?: { id: string; nombre: string; pct: string }[];
  baseRevendedor?: 'sin_iva' | 'con_iva';
}

const pctNum = (t: string) => Number(t.replace(',', '.') || '0');
let contador = 0;

export default function NuevaVenta({ listas, medios, cajas, categorias, clienteInicial, comprobanteInicial, enCuentaCorrienteInicial, abierta, edicion, comprobantes, revendedores = [], baseRevendedor = 'sin_iva' }: Props) {
  const ini = abierta?.datos ?? edicion?.datos;
  const router = useRouter();
  const [clave] = useState(() => crypto.randomUUID()); // la misma venta no se cierra dos veces
  const [cliente, setCliente] = useState<Cliente>(clienteInicial);
  const [busquedaCliente, setBusquedaCliente] = useState('');
  const [resultadosCliente, setResultadosCliente] = useState<Cliente[]>([]);
  const [clienteSinResultados, setClienteSinResultados] = useState(false);
  const [modalCliente, setModalCliente] = useState<string | null>(null);
  const turnoCliente = useRef(0);
  const [comprobante, setComprobante] = useState(ini?.comprobante ?? comprobanteInicial ?? 'remito');
  // Si la venta que se edita tiene un comprobante que hoy no corresponde, se muestra igual: el servidor avisa al cerrar.
  const opcionesComprobante = comprobantes.includes(comprobante) ? comprobantes : [...comprobantes, comprobante];
  const [nroComprobante, setNroComprobante] = useState(ini?.nroComprobante ?? '');
  const [listaId, setListaId] = useState(ini?.listaId ?? clienteInicial.listaId ?? listas[0]?.id ?? '');
  const [fecha, setFecha] = useState(ini?.fecha ?? '');
  // Un solo descuento: por porcentaje o por el total final al que se quiere llegar.
  const [modoDesc, setModoDesc] = useState<'pct' | 'total'>(ini?.modoDesc ?? 'pct');
  const [descTotal, setDescTotal] = useState(ini?.descTotal ?? String(clienteInicial.descuento || 0));
  const [totalFinal, setTotalFinal] = useState(ini?.totalFinal ?? '');
  const [renglones, setRenglones] = useState<Renglon[]>(() => (ini?.renglones ?? []).map((r) => ({ clave: ++contador, ...r })));
  const [busquedaProd, setBusquedaProd] = useState('');
  const [resultadosProd, setResultadosProd] = useState<Producto[]>([]);
  const [cobroTipo, setCobroTipo] = useState<'caja' | 'cuenta_corriente'>(ini?.cobroTipo ?? (enCuentaCorrienteInicial ? 'cuenta_corriente' : 'caja'));
  const [medioId, setMedioId] = useState(ini?.medioId ?? '');
  const [cajaId, setCajaId] = useState(ini?.cajaId ?? '');
  // 2.º medio de pago (D-046): se carga su importe; el 1.º pago es lo que falta para el total.
  const [dosMedios, setDosMedios] = useState(Boolean(ini?.pago2Medio || ini?.pago2Importe));
  const [medio2Id, setMedio2Id] = useState(ini?.pago2Medio ?? '');
  const [caja2Id, setCaja2Id] = useState(ini?.pago2Caja ?? '');
  const [importe2, setImporte2] = useState(ini?.pago2Importe ?? '');
  // Crédito por mercadería a retirar (D-093): se cobra ahora y el total queda a favor del cliente hasta que retire.
  const [aRetirar, setARetirar] = useState(Boolean(ini?.aRetirar));
  const [revId, setRevId] = useState(ini?.revendedorId ?? '');
  const [revPct, setRevPct] = useState(ini?.revendedorPct ?? '');
  const [verRevendedor, setVerRevendedor] = useState(Boolean(ini?.revendedorId));
  const [editarEncabezado, setEditarEncabezado] = useState(false);
  // Top 5 del cliente (D-079): se pide al elegir cliente o cambiar la lista (el precio es el de la lista).
  const [frecuentes, setFrecuentes] = useState<ProductoFrecuente[]>([]);
  useEffect(() => {
    if (cliente.esConsumidorFinal) { setFrecuentes([]); return; }
    let vigente = true;
    productosFrecuentesAccion(cliente.id, listaId || null).then((r) => { if (vigente) setFrecuentes(r); }).catch(() => undefined);
    return () => { vigente = false; };
  }, [cliente.id, cliente.esConsumidorFinal, listaId]);
  const [nota, setNota] = useState(ini?.nota ?? '');
  const [esPedido, setEsPedido] = useState(ini?.pedido ?? false);
  const [entrega] = useState(ini?.entrega ?? ''); // ya no se edita desde la venta; se conserva si venía de un pedido
  const [msg, setMsg] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const refs = useRef<Record<number, HTMLInputElement | null>>({});
  const buscarRef = useRef<HTMLInputElement | null>(null);
  // Enter en cantidad, precio o descuento vuelve al buscador para sumar otro producto.
  const enterABuscar = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); buscarRef.current?.focus(); } };

  const medio = medios.find((m) => m.id === medioId) ?? null;
  // En el orden de preferencia del medio: la primera se propone sola.
  const cajasDeMedio = (m: { cajaIds: string[] } | null | undefined) => (m ? m.cajaIds.map((id) => cajas.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => Boolean(c)) : []);
  const cajasDelMedio = cajasDeMedio(medio);
  const medio2 = medios.find((m) => m.id === medio2Id) ?? null;
  const cajasDelMedio2 = cajasDeMedio(medio2);
  const usaDos = cobroTipo === 'caja' && dosMedios;
  const imp2 = usaDos ? normalizarImporte(importe2 || '') : null;
  const centavos2 = imp2 !== null && !imp2.startsWith('-') ? aCentavos(imp2) : 0;

  const calculo = useMemo(() => {
    try {
      const entrada = renglones.map((r) => {
        const cant = normalizarCantidad(r.cantidad || '0');
        const precio = normalizarImporte(r.precio || '0');
        if (cant === null || precio === null) throw new Error('dato inválido');
        return { cantidad: cant, precio: aCentavos(precio), descuentoPct: pctNum(r.descuentoPct), iva: r.iva };
      });
      const pideTotal = modoDesc === 'total' && totalFinal.trim() !== '';
      const tf = pideTotal ? normalizarImporte(totalFinal) : null;
      if (pideTotal && tf === null) throw new Error('total inválido');
      const v = calcularVenta(entrada, tf !== null ? { totalFinal: aCentavos(tf) } : modoDesc === 'pct' ? pctNum(descTotal) : 0);
      // Con 2 medios, cada parte paga la comisión de su medio.
      const parte1 = usaDos && centavos2 > 0 && centavos2 < v.total ? v.total - centavos2 : v.total;
      const parte2 = v.total - parte1;
      const comision = cobroTipo === 'caja'
        ? (medio ? comisionDeCobro(parte1, medio.comisionPct, medio.ivaComision) : 0) + (parte2 > 0 && medio2 ? comisionDeCobro(parte2, medio2.comisionPct, medio2.ivaComision) : 0)
        : 0;
      return { v, comision, parte1, parte2, ok: true as const };
    } catch {
      return { ok: false as const };
    }
  }, [renglones, modoDesc, descTotal, totalFinal, cobroTipo, medio, usaDos, centavos2, medio2]);
  const pctEquivalente = calculo.ok && calculo.v.subtotal > 0 ? Math.round((calculo.v.descuentoTotal / calculo.v.subtotal) * 10000) / 100 : 0;
  const alternarDescuento = () => {
    if (modoDesc === 'pct') { setTotalFinal(calculo.ok ? deCentavos(calculo.v.total) : ''); setModoDesc('total'); }
    else { setDescTotal(String(pctEquivalente || 0)); setModoDesc('pct'); }
  };

  // ───────── Venta abierta ─────────
  // Se guarda como abierta (cualquier usuario puede retomarla) solo con «Dejar abierta» o «Guardar como pedido» (D-100).
  const [abiertaId, setAbiertaId] = useState<string | null>(abierta?.id ?? null);
  const abiertaRef = useRef<string | null>(abierta?.id ?? null);
  const versionRef = useRef(abierta?.version ?? 0);
  const detenido = useRef(!!edicion);   // editar una venta cerrada no se guarda como borrador
  const cola = useRef<Promise<unknown>>(Promise.resolve());
  const [guardado, setGuardado] = useState<string>(abierta ? 'Venta abierta recuperada' : '');
  const borrador: Borrador = {
    clienteId: cliente.id, comprobante, nroComprobante, listaId: listaId || null, fecha, modoDesc, descTotal, totalFinal, cobroTipo, medioId, cajaId,
    pago2Medio: usaDos ? medio2Id : '', pago2Caja: usaDos ? caja2Id : '', pago2Importe: usaDos ? importe2 : '', revendedorId: revId, revendedorPct: revId ? revPct : '', aRetirar: cobroTipo === 'caja' && aRetirar, nota, pedido: esPedido, entrega: esPedido ? entrega : '',
    total: calculo.ok ? deCentavos(calculo.v.total) : '0',
    renglones: renglones.map((r) => ({ productoId: r.productoId, descripcion: r.descripcion, cantidad: r.cantidad, precio: r.precio, descuentoPct: r.descuentoPct, iva: r.iva, stock: r.stock })),
  };
  const borradorRef = useRef(borrador);
  borradorRef.current = borrador;
  // `forzar` pisa campos del borrador al momento de guardar. «Guardar como pedido» lo usa para marcarlo como pedido: no alcanza
  // con cambiar el estado, porque un render intermedio (por ejemplo, el de un guardado automático en curso) volvía a dejar
  // borradorRef con pedido: false y el pedido se grababa como venta abierta común (no aparecía en el Inicio).
  const guardarAhora = (forzar: Partial<Borrador> = {}): Promise<boolean> => {
    const tarea = cola.current.then(async () => {
      if (detenido.current || borradorRef.current.renglones.length === 0) return false;
      setGuardado('Guardando…');
      const r = await guardarAbiertaAccion(abiertaRef.current, versionRef.current, { ...borradorRef.current, ...forzar });
      if (r.error) {
        if (r.conflicto) detenido.current = true;
        setGuardado('');
        setMsg(r.error);
        return false;
      }
      abiertaRef.current = r.id!;
      versionRef.current = r.version!;
      setAbiertaId(r.id!);
      if (typeof window !== 'undefined') window.history.replaceState(null, '', `/ventas/nueva?abierta=${r.id}`);
      huellaGuardada.current = JSON.stringify(borradorRef.current);
      setGuardado(`Guardada · ${new Date().toLocaleTimeString('es-AR', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })}`);
      return true;
    });
    cola.current = tarea.catch(() => false);
    return tarea;
  };
  const huella = JSON.stringify(borrador);
  const huellaGuardada = useRef(huella); // lo que se cargó al abrir ya está guardado: no se vuelve a guardar sin cambios
  // v2.0 (D-100): ya no se guarda sola mientras se cargan productos (cada guardado refrescaba la pantalla y podía sacar al
  // usuario de donde estaba). Se guarda al cerrar, al «Dejar abierta» o al «Guardar como pedido». Si se quiere salir con
  // cambios sin guardar, el navegador pregunta antes.
  const sinGuardar = renglones.length > 0 && !detenido.current && huella !== huellaGuardada.current;
  useEffect(() => {
    if (!sinGuardar) return;
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [sinGuardar]);
  const dejarAbierta = () => iniciar(async () => {
    setMsg(null);
    if (renglones.length === 0) { setMsg('Cargá al menos un producto para dejar la venta abierta'); return; }
    if (await guardarAhora()) router.push('/ventas');
  });
  // Pedido: la venta queda guardada para entregar más adelante (no mueve caja ni stock hasta convertirla en venta).
  const guardarPedido = () => iniciar(async () => {
    setMsg(null);
    if (renglones.length === 0) { setMsg('Cargá al menos un producto para guardar el pedido'); return; }
    setEsPedido(true);
    if (await guardarAhora({ pedido: true, entrega })) router.push('/panel');
  });
  const descartar = () => iniciar(async () => {
    setMsg(null);
    detenido.current = true;
    await cola.current;
    if (abiertaRef.current) {
      const r = await descartarAbiertaAccion(abiertaRef.current);
      if (r.error) { detenido.current = false; setMsg(r.error); return; }
    }
    router.push('/ventas');
  });

  const buscarCliente = async (q: string) => {
    setBusquedaCliente(q);
    const mio = ++turnoCliente.current;
    const r = q.trim() ? await buscarClientesAccion(q) : [];
    if (mio !== turnoCliente.current) return; // llegó una búsqueda más nueva
    setResultadosCliente(r);
    setClienteSinResultados(q.trim() !== '' && r.length === 0);
  };
  const elegirCliente = (c: Cliente) => {
    setCliente(c);
    setResultadosCliente([]);
    setClienteSinResultados(false);
    setBusquedaCliente('');
    if (c.listaId) setListaId(c.listaId);
    setDescTotal(String(c.descuento || 0));
    setModoDesc('pct');
    if (!c.cuentaCorriente && aCentavos(c.saldo) >= 0 && cobroTipo === 'cuenta_corriente') setCobroTipo('caja');
    if (c.esConsumidorFinal) setARetirar(false);
    if (!c.permiteRevendedor) { setRevId(''); setRevPct(''); setVerRevendedor(false); }
  };
  const buscarProducto = async (q: string) => {
    setBusquedaProd(q);
    setResultadosProd(q.trim() ? await buscarProductosAccion(q, listaId || null) : []);
  };
  const sumarUno = (clave: number) => {
    setRenglones((rs) => rs.map((r) => {
      if (r.clave !== clave) return r;
      const n = Number(r.cantidad.replace(',', '.'));
      return { ...r, cantidad: Number.isFinite(n) ? String(Math.round((n + 1) * 1000) / 1000) : '1' };
    }));
    setResultadosProd([]);
    setBusquedaProd('');
    setTimeout(() => refs.current[clave]?.select(), 0);
  };
  const agregar = (p: Producto) => {
    // Como el prototipo: si el producto ya está, suma uno a su cantidad y el cursor va ahí.
    const ya = renglones.find((r) => r.productoId === p.id);
    if (ya) { sumarUno(ya.clave); return; }
    const clave = ++contador;
    // El producto nuevo va arriba y el cursor pasa a la cantidad.
    setRenglones((r) => [{ clave, productoId: p.id, descripcion: p.nombre, cantidad: '1', precio: p.precio, descuentoPct: '0', iva: p.iva, stock: p.stock }, ...r]);
    setResultadosProd([]);
    setBusquedaProd('');
    setTimeout(() => refs.current[clave]?.select(), 0);
  };
  const agregarLibre = () => {
    const clave = ++contador;
    setRenglones((r) => [{ clave, productoId: null, descripcion: '', cantidad: '1', precio: '', descuentoPct: '0', iva: 21, stock: null }, ...r]);
  };
  const actualizarPrecios = async () => {
    const ids = renglones.map((r) => r.productoId).filter((x): x is string => x !== null);
    if (!ids.length) return;
    const actuales = await buscarProductosAccion('', listaId || null, ids);
    setRenglones((rs) => rs.map((r) => { const p = actuales.find((x) => x.id === r.productoId); return p ? { ...r, precio: p.precio } : r; }));
  };
  const cambiar = (clave: number, campoR: keyof Renglon, valor: string) => setRenglones((rs) => rs.map((r) => (r.clave === clave ? { ...r, [campoR]: valor } : r)));

  const cerrar = () =>
    iniciar(async () => {
      setMsg(null);
      if (cobroTipo === 'caja' && !medioId) { setMsg('Elegí el medio de pago'); return; }
      if (cobroTipo === 'caja' && !cajaId) { setMsg(medio && cajasDelMedio.length === 0 ? 'No hay cajas abiertas para ese medio de pago. Abrí una caja o elegí otro medio.' : 'Elegí la caja donde entra el cobro'); return; }
      if (cobroTipo === 'caja' && aRetirar && renglones.some((x) => x.productoId)) { setMsg('El crédito por mercadería a retirar lleva ítems libres (por ejemplo «Almuerzo»): los productos se cargan cuando los retira'); return; }
      if (usaDos) {
        if (!medio2Id) { setMsg('Elegí el medio del 2.º pago'); return; }
        if (!caja2Id) { setMsg('Elegí la caja del 2.º pago'); return; }
        if (!(centavos2 > 0)) { setMsg('Cargá el importe del 2.º pago'); return; }
        if (calculo.ok && centavos2 >= calculo.v.total) { setMsg('El 2.º pago tiene que ser menor al total de la venta'); return; }
      }
      detenido.current = true;          // ya no se guarda como borrador: se está cerrando
      await cola.current;               // si había un guardado en curso, que termine antes
      const r = await cerrarVentaAccion({
        clave, abiertaId: abiertaRef.current, reemplazaVentaId: edicion?.ventaId ?? null, clienteId: cliente.id, comprobante, nroComprobante, listaId: listaId || null, fecha, descuentoTotalPct: modoDesc === 'pct' ? pctNum(descTotal) : 0, totalFinal: modoDesc === 'total' && totalFinal.trim() !== '' ? totalFinal : null, nota,
        renglones: renglones.map((x) => ({ productoId: x.productoId, descripcion: x.descripcion, cantidad: x.cantidad, precio: x.precio, descuentoPct: pctNum(x.descuentoPct), iva: x.iva })),
        cobro: cobroTipo === 'cuenta_corriente' ? { tipo: 'cuenta_corriente' }
          : { tipo: 'caja', medioPagoId: medioId, cajaId, segundo: usaDos ? { medioPagoId: medio2Id, cajaId: caja2Id, importe: importe2 } : null, aRetirar },
        revendedor: revId ? { id: revId, pct: pctNum(revPct) } : null,
      });
      if (r.error) { detenido.current = !!edicion; setMsg(r.error); return; }
      router.push(`/ventas/${r.id}${r.avisosStock?.length ? `?avisos=${encodeURIComponent(r.avisosStock.join(', '))}` : ''}`);
    });

  const $ = (c: number) => formatearPesos(c);
  const celda = { padding: '4px 6px', borderBottom: '1px solid #d3e6de', fontSize: 14, textAlign: 'left' as const };
  const chico = { ...campo, marginTop: 0, padding: 6 };
  const saldoDeuda = aCentavos(cliente.saldo) > 0;
  // Saldo a favor (por ejemplo, un crédito por mercadería a retirar, D-093): dejar la venta en cuenta corriente lo descuenta,
  // aunque la categoría del cliente no tenga cuenta corriente, mientras lo cubra.
  const aFavor = cliente.esConsumidorFinal ? 0 : Math.max(0, -aCentavos(cliente.saldo));
  const puedeCC = cliente.cuentaCorriente || aFavor > 0;

  return (
    <>
      {msg && <div style={estiloError}>{msg}</div>}
      {edicion && <div style={{ ...tarjeta, borderColor: '#f0c36b', background: '#fffaf0', fontSize: 14 }}>Estás corrigiendo la venta N° {edicion.numero}. Al guardar, esa venta se anula (queda registrada, con sus movimientos revertidos) y se crea una nueva con estos datos.</div>}
      {/* Encabezado (D-079): el cliente bien grande y el resto como texto; el lápiz abre los datos para cambiarlos. */}
      <div style={tarjeta}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, color: '#5c6d66', textTransform: 'uppercase', letterSpacing: 0.5 }}>Cliente</div>
            <button type="button" onClick={() => setEditarEncabezado(true)} title="Cambiar cliente"
              style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', fontFamily: 'Georgia, serif', fontSize: 28, fontWeight: 700, color: '#1d2b26', lineHeight: 1.2 }}>
              {cliente.nombre}
            </button>
            <div style={{ fontSize: 13, color: '#5c6d66', marginTop: 2 }}>
              {cliente.esConsumidorFinal ? 'Consumidor final' : (cliente.categoria ?? 'Sin categoría')}
              {!cliente.esConsumidorFinal && <> · saldo {$(aCentavos(cliente.saldo))}</>}
              {cliente.descuento ? <> · {cliente.descuento}% de descuento</> : null}
            </div>
            {saldoDeuda && <div style={{ color: '#b4571a', fontSize: 13 }}>⚠ Este cliente tiene un saldo pendiente de {$(aCentavos(cliente.saldo))}</div>}
            {aFavor > 0 && <div style={{ color: '#1c7a52', fontSize: 13 }}>✓ Tiene {$(aFavor)} a favor (mercadería a retirar): para descontarlo, dejá esta venta en cuenta corriente.</div>}
          </div>
          <button type="button" style={botonSecundario} onClick={() => setEditarEncabezado(true)} aria-label="Editar cliente, comprobante, lista y fecha" title="Editar cliente, comprobante, lista y fecha">✎ Editar</button>
        </div>
        <div style={{ fontSize: 14, color: '#3d4f48', marginTop: 8, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <span>{ETIQUETAS_COMPROBANTE[comprobante] ?? comprobante}{comprobante.startsWith('factura_') && nroComprobante ? ` N° ${nroComprobante}` : ''}</span>
          <span>Lista: {listas.find((l) => l.id === listaId)?.nombre ?? '—'}</span>
          <span>Fecha: {fecha ? fecha.replace('T', ' ').split(' ').map((x, i) => (i === 0 ? x.split('-').reverse().join('/') : x)).join(' ') : 'ahora'}</span>
        </div>
        {frecuentes.length > 0 && (
          <div style={{ marginTop: 10, borderTop: '1px solid #d3e6de', paddingTop: 8 }}>
            <div style={{ fontSize: 13, color: '#5c6d66', marginBottom: 4 }}>Lo que más lleva este cliente</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {frecuentes.map((p) => (
                <button key={p.id} type="button" onClick={() => agregar(p)} title={`Agregar ${p.nombre} a la venta`}
                  style={{ border: '1px solid #d3e6de', background: '#f3faf6', borderRadius: 999, padding: '4px 10px', fontSize: 13, cursor: 'pointer' }}>
                  <b style={{ color: '#1c9764' }}>+</b> {p.nombre} <span style={{ color: '#5c6d66' }}>· {formatearCantidad(p.unidades)} u. · {$(aCentavos(p.precio))}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {editarEncabezado && (
        <Emergente titulo="Datos de la venta" onCerrar={() => { setEditarEncabezado(false); setResultadosCliente([]); setClienteSinResultados(false); setBusquedaCliente(''); }} ancho={640}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ flex: '2 1 260px', position: 'relative' }}>
            <label style={etiqueta}>Cliente: <b>{cliente.nombre}</b>
              <input style={campo} placeholder="Buscar otro cliente…" value={busquedaCliente} onChange={(e) => buscarCliente(e.target.value)} />
            </label>
            {resultadosCliente.length > 0 && (
              <div style={{ position: 'absolute', zIndex: 5, left: 0, right: 0, background: '#fff', border: '1px solid #d3e6de', borderRadius: 8 }}>
                {resultadosCliente.map((c) => (<div key={c.id} style={{ padding: 8, cursor: 'pointer' }} onClick={() => elegirCliente(c)}>{c.nombre}</div>))}
              </div>
            )}
            {clienteSinResultados && (
              <div style={{ position: 'absolute', zIndex: 5, left: 0, right: 0, background: '#fff', border: '1px solid #d3e6de', borderRadius: 8 }}>
                <div style={{ padding: 8, cursor: 'pointer', color: '#1c9764', fontWeight: 600 }} onClick={() => { setModalCliente(busquedaCliente); setClienteSinResultados(false); setEditarEncabezado(false); }}>+ Crear cliente «{busquedaCliente.trim()}»</div>
              </div>
            )}
          </div>
          <label style={{ ...etiqueta, flex: '1 1 150px' }}>Comprobante
            <select style={campo} value={comprobante} onChange={(e) => setComprobante(e.target.value)}>{opcionesComprobante.map((v) => (<option key={v} value={v}>{ETIQUETAS_COMPROBANTE[v] ?? v}</option>))}</select>
          </label>
          {comprobante.startsWith('factura_') && (
            <label style={{ ...etiqueta, flex: '1 1 140px' }}>N° de factura<input style={campo} value={nroComprobante} onChange={(e) => setNroComprobante(e.target.value)} /></label>
          )}
          <label style={{ ...etiqueta, flex: '1 1 150px' }}>Lista de precios
            <select style={campo} value={listaId} onChange={(e) => setListaId(e.target.value)}>{listas.map((l) => (<option key={l.id} value={l.id}>{l.nombre}</option>))}</select>
          </label>
          <label style={{ ...etiqueta, flex: '1 1 180px' }}>Fecha y hora (opcional)<input style={campo} type="datetime-local" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
          </div>
          <div style={{ marginTop: 12, textAlign: 'right' }}>
            <button type="button" style={boton} onClick={() => { setEditarEncabezado(false); setResultadosCliente([]); setClienteSinResultados(false); setBusquedaCliente(''); }}>Listo</button>
          </div>
        </Emergente>
      )}

      <div style={tarjeta}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', position: 'relative' }}>
          <input ref={buscarRef} style={{ ...campo, marginTop: 0, flex: '3 1 260px' }} placeholder="Buscar producto por nombre o código…" value={busquedaProd} onChange={(e) => buscarProducto(e.target.value)} />
          <button type="button" style={botonSecundario} onClick={agregarLibre}>+ Ítem libre</button>
          <button type="button" style={botonSecundario} onClick={actualizarPrecios}>Actualizar precios</button>
          {resultadosProd.length > 0 && (
            <div style={{ position: 'absolute', zIndex: 5, top: 44, left: 0, right: 0, background: '#fff', border: '1px solid #d3e6de', borderRadius: 8, maxHeight: 300, overflowY: 'auto' }}>
              {resultadosProd.map((p) => (
                <div key={p.id} style={{ padding: 8, cursor: 'pointer', display: 'flex', justifyContent: 'space-between' }} onClick={() => agregar(p)}>
                  <span>{p.nombre}</span><span style={{ color: '#5c6d66' }}>{$(aCentavos(p.precio))} · stock {formatearCantidad(p.stock)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ overflowX: 'auto', marginTop: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={celda}>Producto</th><th style={celda}>Cant.</th><th style={celda}>Precio</th><th style={celda}>Desc. %</th>{muestraIvaDetallado(comprobante) && <th style={celda}>IVA</th>}<th style={celda}>Total</th><th style={celda}></th></tr></thead>
            <tbody>
              {renglones.map((r, i) => {
                const negativo = r.stock !== null && Number(r.stock) - Number(r.cantidad.replace(',', '.') || 0) < 0;
                return (
                  <tr key={r.clave}>
                    <td style={celda}>
                      {r.productoId ? r.descripcion : <input style={chico} placeholder="Descripción" value={r.descripcion} onChange={(e) => cambiar(r.clave, 'descripcion', e.target.value)} />}
                      {negativo && <div style={{ color: '#b4571a', fontSize: 12 }}>⚠ Queda con stock negativo ({formatearCantidad(r.stock!)} en stock)</div>}
                    </td>
                    <td style={{ ...celda, width: 80 }}><input ref={(el) => { refs.current[r.clave] = el; }} style={chico} inputMode="decimal" value={r.cantidad} onKeyDown={enterABuscar} onChange={(e) => cambiar(r.clave, 'cantidad', e.target.value)} /></td>
                    <td style={{ ...celda, width: 110 }}><input style={chico} inputMode="decimal" value={r.precio} onKeyDown={enterABuscar} onChange={(e) => cambiar(r.clave, 'precio', e.target.value)} /></td>
                    <td style={{ ...celda, width: 70 }}><input style={chico} inputMode="decimal" value={r.descuentoPct} onKeyDown={enterABuscar} onChange={(e) => cambiar(r.clave, 'descuentoPct', e.target.value)} /></td>
                    {muestraIvaDetallado(comprobante) && (
                      <td style={{ ...celda, width: 70 }}><select style={chico} value={r.iva} onChange={(e) => setRenglones((rs) => rs.map((x) => (x.clave === r.clave ? { ...x, iva: Number(e.target.value) } : x)))}>{[0, 10.5, 21, 27].map((a) => (<option key={a} value={a}>{a}%</option>))}</select></td>
                    )}
                    <td style={{ ...celda, whiteSpace: 'nowrap' }}>{calculo.ok ? $(calculo.v.renglones[i]!.subtotal) : '—'}</td>
                    <td style={celda}><button type="button" style={botonSecundario} onClick={() => setRenglones((rs) => rs.filter((x) => x.clave !== r.clave))}>✕</button></td>
                  </tr>
                );
              })}
              {renglones.length === 0 && (<tr><td style={celda} colSpan={7}>Buscá un producto para agregarlo.</td></tr>)}
            </tbody>
          </table>
        </div>
      </div>

      <div style={tarjeta}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
          <div style={{ ...etiqueta, flex: '0 1 230px', marginBottom: 0 }}>Descuento total
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <button type="button" style={{ ...botonSecundario, whiteSpace: 'nowrap' }} title="Cambiar entre porcentaje y total final" onClick={alternarDescuento}>{modoDesc === 'pct' ? '% descuento' : '$ total final'} ⇄</button>
              {modoDesc === 'pct'
                ? <input style={{ ...campo, marginTop: 0 }} inputMode="decimal" aria-label="Descuento en porcentaje" value={descTotal} onChange={(e) => setDescTotal(e.target.value)} />
                : <input style={{ ...campo, marginTop: 0 }} inputMode="decimal" aria-label="Total final" value={totalFinal} onChange={(e) => setTotalFinal(e.target.value)} />}
            </div>
          </div>
          <label style={{ ...etiqueta, flex: '3 1 260px', marginBottom: 0 }}>Nota<input style={campo} value={nota} onChange={(e) => setNota(e.target.value)} /></label>
        </div>
        <div style={{ textAlign: 'right', marginTop: 12 }}>
          {calculo.ok && calculo.v.descuentoTotal > 0 && <div>Subtotal {$(calculo.v.subtotal)} · Descuento: −{$(calculo.v.descuentoTotal)} ({String(pctEquivalente).replace('.', ',')} %)</div>}
          {calculo.ok && calculo.v.descuentoTotal < 0 && <div>Subtotal {$(calculo.v.subtotal)} · Recargo: +{$(-calculo.v.descuentoTotal)} ({String(-pctEquivalente).replace('.', ',')} %)</div>}
          {!calculo.ok && modoDesc === 'total' && totalFinal.trim() !== '' && renglones.length > 0 && <div style={{ color: '#b4571a', fontSize: 13 }}>Revisá el total final.</div>}
          <div style={{ fontSize: 24 }}><b>Total {calculo.ok ? $(calculo.v.total) : '—'}</b></div>
          {calculo.ok && muestraIvaDetallado(comprobante) && <div style={{ color: '#5c6d66', fontSize: 13 }}>IVA incluido en el total: {$(calculo.v.ivaIncluido)}</div>}
          {calculo.ok && calculo.comision > 0 && <div style={{ color: '#5c6d66', fontSize: 13 }}>Comisión {$(calculo.comision)} · Neto a cobrar {$(calculo.v.total - calculo.comision)}</div>}
        </div>
      </div>

      <div style={tarjeta}>
        <b>Cobro</b>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginTop: 8 }}>
          {/* Como el prototipo: la opción está siempre a la vista dentro de la venta; si el cliente no tiene cuenta corriente, se explica por qué. */}
          <div style={{ flex: '1 1 100%' }}>
            <label style={{ fontSize: 14, color: puedeCC ? undefined : '#8a9b94' }}>
              <input type="checkbox" disabled={!puedeCC} checked={cobroTipo === 'cuenta_corriente'} onChange={(e) => setCobroTipo(e.target.checked ? 'cuenta_corriente' : 'caja')} /> Dejar en cuenta corriente (se paga $0)
            </label>
            {!puedeCC && <div style={{ fontSize: 12, color: '#5c6d66' }}>{cliente.esConsumidorFinal ? 'El consumidor final no tiene cuenta corriente: elegí o creá el cliente.' : 'Este cliente no tiene cuenta corriente habilitada (se activa en Clientes → Categorías).'}</div>}
            {cobroTipo === 'cuenta_corriente' && aFavor === 0 && <div style={{ fontSize: 12, color: '#5c6d66' }}>Se registra un pago de $ 0: el total queda en la cuenta del cliente.</div>}
            {cobroTipo === 'cuenta_corriente' && aFavor > 0 && calculo.ok && (
              <div style={{ fontSize: 12, color: !cliente.cuentaCorriente && calculo.v.total > aFavor ? '#b4571a' : '#5c6d66' }}>
                Se descuenta de su saldo a favor ({$(aFavor)}).{' '}
                {calculo.v.total === aFavor ? 'Queda en $ 0.'
                  : calculo.v.total < aFavor ? `Le quedan ${$(aFavor - calculo.v.total)} a favor.`
                  : cliente.cuentaCorriente ? `Quedan ${$(calculo.v.total - aFavor)} a cobrar en su cuenta.`
                  : `Faltan ${$(calculo.v.total - aFavor)}: el cliente no tiene cuenta corriente habilitada, así que la venta no puede superar su saldo a favor.`}
              </div>
            )}
          </div>
          {cobroTipo === 'caja' && (
            <>
              <label style={{ ...etiqueta, flex: '1 1 160px', marginBottom: 0 }}>Medio de pago
                <select style={campo} value={medioId} onChange={(e) => { setMedioId(e.target.value); setCajaId(cajasDeMedio(medios.find((m) => m.id === e.target.value))[0]?.id ?? ''); }}>
                  <option value="">Elegir…</option>{medios.map((m) => (<option key={m.id} value={m.id}>{m.nombre}</option>))}
                </select>
              </label>
              <label style={{ ...etiqueta, flex: '1 1 160px', marginBottom: 0 }}>Caja
                <select style={campo} value={cajaId} onChange={(e) => setCajaId(e.target.value)}>
                  <option value="">Elegir…</option>{cajasDelMedio.map((c) => (<option key={c.id} value={c.id}>{c.nombre}</option>))}
                </select>
              </label>
              {medio && cajasDelMedio.length === 0 && <span style={{ color: '#b4571a', fontSize: 13 }}>No hay cajas abiertas habilitadas para este medio.</span>}
              <div style={{ flex: '1 1 100%' }}>
                <label style={{ fontSize: 14, color: cliente.esConsumidorFinal ? '#8a9b94' : undefined }}>
                  <input type="checkbox" disabled={cliente.esConsumidorFinal} checked={aRetirar && !cliente.esConsumidorFinal} onChange={(e) => setARetirar(e.target.checked)} /> Crédito por mercadería a retirar
                </label>
                {cliente.esConsumidorFinal && <div style={{ fontSize: 12, color: '#5c6d66' }}>El crédito queda en la cuenta del cliente: elegí o creá el cliente.</div>}
                {aRetirar && !cliente.esConsumidorFinal && (
                  <div style={{ fontSize: 12, color: '#5c6d66' }}>
                    Se cobra ahora y el total queda a favor del cliente. Cargá un ítem libre con el concepto de la factura (por ejemplo «Almuerzo»).
                    Cuando retire, hacé la venta con los productos y dejala en cuenta corriente: descuenta el stock y el saldo a favor, sin pasar otra vez por la caja.
                  </div>
                )}
              </div>
              {!dosMedios && (
                <div style={{ flex: '1 1 100%' }}>
                  <button type="button" style={{ ...botonSecundario, padding: '4px 10px' }}
                    onClick={() => { const m = medios.find((x) => x.id !== medioId) ?? null; setDosMedios(true); setMedio2Id(m?.id ?? ''); setCaja2Id(cajasDeMedio(m)[0]?.id ?? ''); setImporte2(''); }}>
                    + Pagar con 2 medios
                  </button>
                </div>
              )}
              {dosMedios && (
                <>
                  <label style={{ ...etiqueta, flex: '1 1 120px', marginBottom: 0 }}>2.º pago: importe
                    <input style={campo} inputMode="decimal" value={importe2} onChange={(e) => setImporte2(e.target.value)} />
                  </label>
                  <label style={{ ...etiqueta, flex: '1 1 160px', marginBottom: 0 }}>Medio del 2.º pago
                    <select style={campo} value={medio2Id} onChange={(e) => { setMedio2Id(e.target.value); setCaja2Id(cajasDeMedio(medios.find((m) => m.id === e.target.value))[0]?.id ?? ''); }}>
                      <option value="">Elegir…</option>{medios.map((m) => (<option key={m.id} value={m.id}>{m.nombre}</option>))}
                    </select>
                  </label>
                  <label style={{ ...etiqueta, flex: '1 1 160px', marginBottom: 0 }}>Caja del 2.º pago
                    <select style={campo} value={caja2Id} onChange={(e) => setCaja2Id(e.target.value)}>
                      <option value="">Elegir…</option>{cajasDelMedio2.map((c) => (<option key={c.id} value={c.id}>{c.nombre}</option>))}
                    </select>
                  </label>
                  <div style={{ flex: '1 1 100%', fontSize: 13, color: '#5c6d66' }}>
                    1.º pago: <b>{calculo.ok ? $(calculo.parte1) : '—'}</b> con {medio?.nombre ?? 'el 1.º medio'}
                    {calculo.ok && centavos2 >= calculo.v.total && calculo.v.total > 0 && <span style={{ color: '#b4571a' }}> · el 2.º pago tiene que ser menor al total</span>}
                    {' · '}<button type="button" style={{ background: 'none', border: 0, padding: 0, color: '#1c9764', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}
                      onClick={() => { setDosMedios(false); setMedio2Id(''); setCaja2Id(''); setImporte2(''); }}>Quitar 2.º medio</button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
        {/* Revendedor (D-075): un botón, solo si el cliente lo permite (o si la venta ya lo traía). */}
        {!verRevendedor && revendedores.length > 0 && cliente.permiteRevendedor && (
          <div style={{ marginTop: 12 }}>
            <button type="button" style={botonSecundario} onClick={() => setVerRevendedor(true)}>+ Revendedor</button>
          </div>
        )}
        {verRevendedor && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginTop: 12 }}>
            <label style={{ ...etiqueta, flex: '1 1 220px', marginBottom: 0 }}>Revendedor
              <select style={campo} value={revId} onChange={(e) => { setRevId(e.target.value); const r = revendedores.find((x) => x.id === e.target.value); setRevPct(r ? String(Number(r.pct)) : ''); }}>
                <option value="">Elegir revendedor…</option>
                {revendedores.map((r) => (<option key={r.id} value={r.id}>{r.nombre} ({Number(r.pct)}%)</option>))}
                {revId && !revendedores.some((r) => r.id === revId) && <option value={revId}>Revendedor archivado</option>}
              </select>
            </label>
            {revId && (
              <label style={{ ...etiqueta, flex: '0 1 120px', marginBottom: 0 }}>% comisión
                <input style={campo} inputMode="decimal" value={revPct} onChange={(e) => setRevPct(e.target.value)} />
              </label>
            )}
            {revId && calculo.ok && (
              <div style={{ fontSize: 13, color: '#5c6d66', flex: '1 1 220px' }}>
                Comisión {$(Math.round(((baseRevendedor === 'con_iva' ? calculo.v.total : calculo.v.total - calculo.v.ivaIncluido) * pctNum(revPct)) / 100))} ({baseRevendedor === 'con_iva' ? 'con' : 'sin'} IVA)
                {cobroTipo === 'cuenta_corriente' ? ' · se acredita según Ajustes → Revendedores' : ''}
              </div>
            )}
            <button type="button" style={{ background: 'none', border: 0, padding: 0, color: '#1c9764', textDecoration: 'underline', cursor: 'pointer', font: 'inherit', fontSize: 13 }}
              onClick={() => { setRevId(''); setRevPct(''); setVerRevendedor(false); }}>Quitar revendedor</button>
          </div>
        )}
        <div style={{ marginTop: 14 }}>
          <button type="button" style={{ ...boton, fontSize: 16, padding: '12px 20px' }} disabled={pend || renglones.length === 0 || !calculo.ok} onClick={cerrar}>{pend ? 'Guardando…' : edicion ? 'Guardar cambios' : 'Cerrar venta'}</button>{' '}
          {!edicion && <button type="button" style={botonSecundario} disabled={pend || renglones.length === 0} onClick={dejarAbierta}>Dejar abierta</button>}{' '}
          {!edicion && <button type="button" style={botonSecundario} disabled={pend || renglones.length === 0} onClick={guardarPedido}>Guardar como pedido</button>}{' '}
          {edicion && <button type="button" style={botonSecundario} disabled={pend} onClick={() => router.push(`/ventas/${edicion.ventaId}`)}>Cancelar edición</button>}{' '}
          {abiertaId && !edicion && <button type="button" style={botonSecundario} disabled={pend} onClick={() => { if (window.confirm(esPedido ? '¿Cancelar este pedido? No se puede recuperar.' : '¿Descartar esta venta abierta? No se puede recuperar.')) descartar(); }}>Descartar</button>}
          {guardado && <span style={{ marginLeft: 10, color: '#5c6d66', fontSize: 13 }}>{guardado}</span>}
        </div>
      </div>
      {modalCliente !== null && (
        <ModalNuevoCliente
          nombreInicial={modalCliente} categorias={categorias}
          onCerrar={() => setModalCliente(null)}
          onCreado={(c) => { setModalCliente(null); if (c.cliente) elegirCliente(c.cliente); else setMsg('Cliente creado, pero no se pudo cargar en la venta: buscalo de nuevo.'); }}
        />
      )}
    </>
  );
}

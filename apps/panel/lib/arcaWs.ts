// Servicios web de ARCA (D-063), sin base de datos: pedido de acceso al WSAA y consultas al WSFEv1.
// SaaS Gestión se autentica con SU certificado; cada comercio le delega el servicio «Facturación electrónica»
// y las consultas van a nombre del CUIT del comercio (campo Auth.Cuit). Sin delegación, ARCA responde el error 600.
import { firmarCms } from './arcaCms.ts';
import { fetchArca } from './arcaHttp.ts';

export type AmbienteArca = 'homologacion' | 'produccion';

export const URLS: Record<AmbienteArca, { wsaa: string; wsfe: string }> = {
  homologacion: { wsaa: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms', wsfe: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx' },
  produccion: { wsaa: 'https://wsaa.afip.gov.ar/ws/services/LoginCms', wsfe: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx' },
};

/** Configuración de la plataforma (no de un comercio): el CUIT, certificado y clave de SaaS Gestión ante ARCA. */
export interface ConfigArca { ambiente: AmbienteArca; cuit: string; cert: string; clave: string }

export class ErrorDeArca extends Error {
  readonly codigo: string | null;
  constructor(mensaje: string, codigo: string | null = null) { super(mensaje); this.codigo = codigo; }
}

/** Lee el PEM de una variable: acepta el PEM tal cual (con \n escapados) o en base64. */
function pemDe(valor: string): string {
  const v = valor.trim();
  if (v.includes('-----BEGIN')) return v.replace(/\\n/g, '\n');
  return Buffer.from(v, 'base64').toString('utf8');
}

/**
 * La configuración de ARCA de esta instalación, o null si falta algo. Producción de Vercel usa producción de ARCA,
 * salvo que ARCA_AMBIENTE=homologacion la baje a prueba (D-068); cualquier otro entorno de Vercel usa siempre
 * homologación, y fuera de Vercel ARCA_AMBIENTE=produccion la sube (solo para pruebas a mano).
 */
export function ambienteArca(env: NodeJS.ProcessEnv = process.env): AmbienteArca {
  if (env.VERCEL_ENV === 'production') return env.ARCA_AMBIENTE === 'homologacion' ? 'homologacion' : 'produccion';
  if (env.VERCEL_ENV) return 'homologacion';
  return env.ARCA_AMBIENTE === 'produccion' ? 'produccion' : 'homologacion';
}

export function configArca(env: NodeJS.ProcessEnv = process.env): ConfigArca | null {
  const ambiente = ambienteArca(env);
  const cuit = (env.ARCA_CUIT ?? '').replace(/\D/g, '');
  if (cuit.length !== 11 || !env.ARCA_CERT || !env.ARCA_CLAVE) return null;
  return { ambiente, cuit, cert: pemDe(env.ARCA_CERT), clave: pemDe(env.ARCA_CLAVE) };
}

// ───────── XML ─────────
export const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const desc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** Primer valor de una etiqueta (con o sin prefijo de espacio de nombres). */
export function etiqueta(xml: string, nombre: string): string | null {
  const m = new RegExp(`<(?:[\\w-]+:)?${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nombre}>`).exec(xml);
  return m ? desc(m[1]!.trim()) : null;
}
export function etiquetas(xml: string, nombre: string): string[] {
  const r = new RegExp(`<(?:[\\w-]+:)?${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nombre}>`, 'g');
  return [...xml.matchAll(r)].map((m) => m[1]!);
}

// ───────── WSAA ─────────
/** Fecha con la hora de Argentina (−03:00), como la muestran los ejemplos de ARCA. */
function fechaArca(d: Date): string {
  const a = new Date(d.getTime() - 3 * 3600_000);
  return a.toISOString().slice(0, 19) + '-03:00';
}

/** Pedido de acceso (TRA). Se fecha 10 minutos atrás para tolerar diferencias de reloj. */
export function armarTra(servicio: string, ahora: Date = new Date()): string {
  return '<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header>'
    + `<uniqueId>${Math.floor(ahora.getTime() / 1000)}</uniqueId>`
    + `<generationTime>${fechaArca(new Date(ahora.getTime() - 10 * 60_000))}</generationTime>`
    + `<expirationTime>${fechaArca(new Date(ahora.getTime() + 10 * 60_000))}</expirationTime>`
    + `</header><service>${escXml(servicio)}</service></loginTicketRequest>`;
}

export interface Ticket { token: string; sign: string; vence: Date }

/** Pide un ticket de acceso al WSAA. Vale unas 12 horas y hay que reutilizarlo: ARCA rechaza pedir otro mientras haya uno vigente. */
export async function pedirTicket(cfg: ConfigArca, servicio = 'wsfe', f: typeof fetch = fetchArca, ahora: Date = new Date()): Promise<Ticket> {
  const cms = firmarCms(Buffer.from(armarTra(servicio, ahora), 'utf8'), cfg.cert, cfg.clave, ahora).toString('base64');
  const sobre = '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">'
    + `<soapenv:Header/><soapenv:Body><wsaa:loginCms><wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`;
  const r = await llamar(f, URLS[cfg.ambiente].wsaa, '""', sobre);
  const falla = etiqueta(r, 'faultstring');
  if (falla) {
    const codigo = etiqueta(r, 'faultcode');
    if (/ya posee un TA valido/i.test(falla)) throw new ErrorDeArca('ARCA ya entregó un acceso que sigue vigente y no está guardado. Se puede volver a probar en unos minutos.', 'ta_vigente');
    throw new ErrorDeArca(`ARCA rechazó el acceso: ${falla}`, codigo);
  }
  const respuesta = etiqueta(r, 'loginCmsReturn');
  const token = respuesta && etiqueta(respuesta, 'token');
  const sign = respuesta && etiqueta(respuesta, 'sign');
  const vence = respuesta && etiqueta(respuesta, 'expirationTime');
  if (!token || !sign || !vence || Number.isNaN(Date.parse(vence))) throw new ErrorDeArca('Respuesta inesperada del servicio de acceso de ARCA');
  return { token, sign, vence: new Date(vence) };
}

/** Un dato técnico corto del corte (código o motivo de TLS), para poder diagnosticarlo desde la pantalla. */
export function causaDeRed(e: unknown): string {
  const x = e as { code?: unknown; reason?: unknown; name?: unknown; cause?: { code?: unknown; reason?: unknown } } | null;
  const partes = [x?.code, x?.reason, x?.cause?.code, x?.cause?.reason].filter((v): v is string => typeof v === 'string' && v.length > 0);
  if (!partes.length && x?.name === 'TimeoutError') partes.push('sin respuesta en 20 segundos');
  return [...new Set(partes)].join(', ').slice(0, 120);
}

async function llamar(f: typeof fetch, url: string, accion: string, sobre: string): Promise<string> {
  let r: Response;
  try {
    r = await f(url, { method: 'POST', headers: { 'content-type': 'text/xml; charset=utf-8', SOAPAction: accion }, body: sobre, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    const causa = causaDeRed(e);
    console.error('ARCA: falló la conexión con', url, e);
    throw new ErrorDeArca(`No se pudo comunicar con ARCA${causa ? ` (${causa})` : ''}. Puede estar fuera de servicio: probá de nuevo en un rato.`, 'red');
  }
  const texto = await r.text();
  if (!r.ok && !/faultstring/.test(texto)) throw new ErrorDeArca(`ARCA respondió con un error (${r.status}). Probá de nuevo en un rato.`, 'http');
  return texto;
}

// ───────── WSFEv1 ─────────
export interface PuntoDeVentaArca { numero: number; tipo: string; bloqueado: boolean; baja: string | null }
interface ErrorWsfe { codigo: number; mensaje: string }

function errores(xml: string): ErrorWsfe[] {
  const bloque = etiqueta(xml, 'Errors');
  if (!bloque) return [];
  return etiquetas(bloque, 'Err').map((e) => ({ codigo: Number(etiqueta(e, 'Code')), mensaje: etiqueta(e, 'Msg') ?? '' }));
}

/** Traduce los errores de ARCA que puede encontrarse el comercio al conectar. */
function errorDeConsulta(es: ErrorWsfe[]): ErrorDeArca {
  const e = es[0]!;
  if (e.codigo === 600 && /relaciones/i.test(e.mensaje)) {
    return new ErrorDeArca('Todavía no delegaste el servicio de Facturación electrónica a SaaS Gestión en ARCA (paso 1).', 'sin_delegacion');
  }
  return new ErrorDeArca(`ARCA respondió: ${e.mensaje} (código ${e.codigo})`, String(e.codigo));
}

async function wsfe(cfg: ConfigArca, ticket: Ticket, cuit: string, metodo: string, extra = '', f: typeof fetch = fetchArca): Promise<string> {
  const sobre = '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/"><soap:Body>'
    + `<ar:${metodo}><ar:Auth><ar:Token>${escXml(ticket.token)}</ar:Token><ar:Sign>${escXml(ticket.sign)}</ar:Sign><ar:Cuit>${escXml(cuit)}</ar:Cuit></ar:Auth>${extra}</ar:${metodo}>`
    + '</soap:Body></soap:Envelope>';
  const r = await llamar(f, URLS[cfg.ambiente].wsfe, `"http://ar.gov.afip.dif.FEV1/${metodo}"`, sobre);
  const falla = etiqueta(r, 'faultstring');
  if (falla) throw new ErrorDeArca(`ARCA rechazó la consulta: ${falla}`, 'fault');
  return r;
}

/** Puntos de venta habilitados para web services del CUIT. «Sin resultados» (602) es una lista vacía, no un error. */
export async function puntosDeVenta(cfg: ConfigArca, ticket: Ticket, cuit: string, f: typeof fetch = fetchArca): Promise<PuntoDeVentaArca[]> {
  const r = await wsfe(cfg, ticket, cuit, 'FEParamGetPtosVenta', '', f);
  const es = errores(r).filter((e) => e.codigo !== 602);
  if (es.length) throw errorDeConsulta(es);
  return etiquetas(r, 'PtoVenta').map((p) => {
    const baja = etiqueta(p, 'FchBaja');
    return { numero: Number(etiqueta(p, 'Nro')), tipo: etiqueta(p, 'EmisionTipo') ?? '', bloqueado: etiqueta(p, 'Bloqueado') === 'S', baja: baja && baja !== 'NULL' ? baja : null };
  }).filter((p) => Number.isInteger(p.numero) && p.numero > 0);
}

/** Códigos de ARCA de los comprobantes que emite el gestor. */
export const TIPOS_COMPROBANTE = { factura_a: 1, nota_credito_a: 3, factura_b: 6, nota_credito_b: 8, factura_c: 11, nota_credito_c: 13 } as const;

/** Último número autorizado de un tipo de comprobante en el punto de venta (0 si todavía no se emitió ninguno). */
export async function ultimoAutorizado(cfg: ConfigArca, ticket: Ticket, cuit: string, puntoVenta: number, tipo: number, f: typeof fetch = fetchArca): Promise<number> {
  const r = await wsfe(cfg, ticket, cuit, 'FECompUltimoAutorizado', `<ar:PtoVta>${puntoVenta}</ar:PtoVta><ar:CbteTipo>${tipo}</ar:CbteTipo>`, f);
  const es = errores(r);
  if (es.length) throw errorDeConsulta(es);
  const n = Number(etiqueta(r, 'CbteNro'));
  if (!Number.isInteger(n) || n < 0) throw new ErrorDeArca('Respuesta inesperada de ARCA al consultar la numeración');
  return n;
}

// ───────── Emisión (D-064) ─────────
export interface PedidoCae {
  puntoVenta: number; tipo: number; numero: number; fecha: string; docTipo: number; docNro: string; condicionReceptor: number;
  /** Importes en pesos con dos decimales («1234.50»). */
  total: string; neto: string; iva: string;
  alicuotas: { id: number; base: string; iva: string }[];
  asociado?: { tipo: number; puntoVenta: number; numero: number; cuit: string; fecha: string } | null;
  periodo?: { desde: string; hasta: string } | null;
}

export interface RespuestaCae { resultado: 'A' | 'R'; cae: string | null; vence: string | null; observaciones: string[] }

/** Arma el pedido de FECAESolicitar con los elementos en el orden que exige el WSDL. */
export function cuerpoCae(p: PedidoCae): string {
  const asociado = p.asociado
    ? `<ar:CbtesAsoc><ar:CbteAsoc><ar:Tipo>${p.asociado.tipo}</ar:Tipo><ar:PtoVta>${p.asociado.puntoVenta}</ar:PtoVta><ar:Nro>${p.asociado.numero}</ar:Nro><ar:Cuit>${escXml(p.asociado.cuit)}</ar:Cuit><ar:CbteFch>${escXml(p.asociado.fecha)}</ar:CbteFch></ar:CbteAsoc></ar:CbtesAsoc>`
    : '';
  const iva = p.alicuotas.length
    ? `<ar:Iva>${p.alicuotas.map((a) => `<ar:AlicIva><ar:Id>${a.id}</ar:Id><ar:BaseImp>${a.base}</ar:BaseImp><ar:Importe>${a.iva}</ar:Importe></ar:AlicIva>`).join('')}</ar:Iva>`
    : '';
  const periodo = p.periodo ? `<ar:PeriodoAsoc><ar:FchDesde>${escXml(p.periodo.desde)}</ar:FchDesde><ar:FchHasta>${escXml(p.periodo.hasta)}</ar:FchHasta></ar:PeriodoAsoc>` : '';
  return `<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>${p.puntoVenta}</ar:PtoVta><ar:CbteTipo>${p.tipo}</ar:CbteTipo></ar:FeCabReq>`
    + '<ar:FeDetReq><ar:FECAEDetRequest>'
    + `<ar:Concepto>1</ar:Concepto><ar:DocTipo>${p.docTipo}</ar:DocTipo><ar:DocNro>${escXml(p.docNro)}</ar:DocNro>`
    + `<ar:CbteDesde>${p.numero}</ar:CbteDesde><ar:CbteHasta>${p.numero}</ar:CbteHasta><ar:CbteFch>${escXml(p.fecha)}</ar:CbteFch>`
    + `<ar:ImpTotal>${p.total}</ar:ImpTotal><ar:ImpTotConc>0</ar:ImpTotConc><ar:ImpNeto>${p.neto}</ar:ImpNeto><ar:ImpOpEx>0</ar:ImpOpEx><ar:ImpTrib>0</ar:ImpTrib><ar:ImpIVA>${p.iva}</ar:ImpIVA>`
    + `<ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz><ar:CondicionIVAReceptorId>${p.condicionReceptor}</ar:CondicionIVAReceptorId>`
    + asociado + iva + periodo
    + '</ar:FECAEDetRequest></ar:FeDetReq></ar:FeCAEReq>';
}

/** Pide el CAE de un comprobante. Un rechazo de ARCA vuelve como resultado 'R' con sus motivos (no es una excepción). */
export async function solicitarCae(cfg: ConfigArca, ticket: Ticket, cuit: string, p: PedidoCae, f: typeof fetch = fetchArca): Promise<RespuestaCae> {
  const r = await wsfe(cfg, ticket, cuit, 'FECAESolicitar', cuerpoCae(p), f);
  const det = etiqueta(r, 'FECAEDetResponse');
  const motivos = [
    ...errores(r).map((e) => `${e.mensaje} (${e.codigo})`),
    ...(det ? etiquetas(det, 'Obs').map((o) => `${etiqueta(o, 'Msg') ?? ''} (${etiqueta(o, 'Code')})`) : []),
  ];
  if (!det) {
    // Errores de formato o de autorización: no hay detalle del comprobante.
    if (errores(r).some((e) => e.codigo === 600)) throw errorDeConsulta(errores(r));
    return { resultado: 'R', cae: null, vence: null, observaciones: motivos.length ? motivos : ['ARCA rechazó el comprobante sin explicar el motivo'] };
  }
  const resultado = etiqueta(det, 'Resultado');
  const cae = etiqueta(det, 'CAE');
  const vence = etiqueta(det, 'CAEFchVto');
  if (resultado === 'A' && cae && /^\d{14}$/.test(cae) && vence && /^\d{8}$/.test(vence)) return { resultado: 'A', cae, vence, observaciones: motivos };
  return { resultado: 'R', cae: null, vence: null, observaciones: motivos.length ? motivos : ['ARCA rechazó el comprobante'] };
}

export interface ComprobanteConsultado { cae: string; vence: string; total: string; docNro: string; fecha: string }

/** Busca un comprobante ya autorizado (para no repetirlo si un pedido anterior se cortó). null si ARCA no lo tiene. */
export async function consultarComprobante(cfg: ConfigArca, ticket: Ticket, cuit: string, puntoVenta: number, tipo: number, numero: number, f: typeof fetch = fetchArca): Promise<ComprobanteConsultado | null> {
  const r = await wsfe(cfg, ticket, cuit, 'FECompConsultar', `<ar:FeCompConsReq><ar:CbteTipo>${tipo}</ar:CbteTipo><ar:CbteNro>${numero}</ar:CbteNro><ar:PtoVta>${puntoVenta}</ar:PtoVta></ar:FeCompConsReq>`, f);
  const es = errores(r);
  if (es.some((e) => e.codigo === 602)) return null;
  if (es.length) throw errorDeConsulta(es);
  const g = etiqueta(r, 'ResultGet');
  const cae = g && etiqueta(g, 'CodAutorizacion');
  if (!g || !cae || etiqueta(g, 'Resultado') !== 'A') return null;
  return { cae, vence: etiqueta(g, 'FchVto') ?? '', total: etiqueta(g, 'ImpTotal') ?? '', docNro: etiqueta(g, 'DocNro') ?? '', fecha: etiqueta(g, 'CbteFch') ?? '' };
}

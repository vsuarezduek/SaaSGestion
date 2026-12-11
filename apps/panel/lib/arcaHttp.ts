// Transporte HTTPS para los servicios web de ARCA (D-070).
// Los servidores de ARCA negocian parámetros Diffie-Hellman que OpenSSL 3 (el de Node en Vercel) rechaza con su nivel de
// seguridad por defecto («dh key too small»), y la conexión se corta antes de llegar. Por eso, solo para ARCA, se baja el
// nivel a 1 (lo mismo que recomiendan las librerías de facturación de la comunidad). TLS 1.2 o superior sigue siendo obligatorio.
import { Agent, request } from 'node:https';

const agente = new Agent({ keepAlive: true, ciphers: 'DEFAULT@SECLEVEL=1', minVersion: 'TLSv1.2' });

/** Mismo contrato que fetch, para los POST de SOAP a ARCA. */
export const fetchArca = ((entrada: string | URL | Request, init: RequestInit = {}) => new Promise<Response>((resolver, rechazar) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  const cuerpo = typeof init.body === 'string' ? init.body : '';
  const encabezados: Record<string, string> = { ...(init.headers as Record<string, string> | undefined), 'content-length': String(Buffer.byteLength(cuerpo)) };
  const pedido = request(url, { method: init.method ?? 'GET', headers: encabezados, agent: agente, signal: init.signal ?? undefined }, (r) => {
    const partes: Buffer[] = [];
    r.on('data', (p: Buffer) => partes.push(p));
    r.on('error', rechazar);
    r.on('end', () => resolver(new Response(Buffer.concat(partes), { status: r.statusCode ?? 502 })));
  });
  pedido.on('error', rechazar);
  pedido.end(cuerpo);
})) as typeof fetch;

// Firma CMS (PKCS#7 SignedData) del pedido de acceso al WSAA de ARCA (D-063), sin dependencias: Node firma con RSA-SHA256
// y acá se arma el sobre ASN.1 (DER) a mano. Es el equivalente a `openssl cms -sign -nodetach -outform DER -md sha256`.
import { createHash, createPrivateKey, createSign, X509Certificate } from 'node:crypto';

// ───────── DER mínimo ─────────
function largo(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag: number, ...contenido: Buffer[]): Buffer => {
  const c = Buffer.concat(contenido);
  return Buffer.concat([Buffer.from([tag]), largo(c.length), c]);
};
const secuencia = (...c: Buffer[]) => tlv(0x30, ...c);
const conjunto = (...c: Buffer[]) => tlv(0x31, ...c);
/** SET OF en DER: los elementos van ordenados por su codificación. */
const conjuntoOrdenado = (...c: Buffer[]) => conjunto(...[...c].sort(Buffer.compare));
const entero = (n: number) => tlv(0x02, Buffer.from([n]));
const octetos = (b: Buffer) => tlv(0x04, b);
const nulo = Buffer.from([0x05, 0x00]);
const explicito = (n: number, ...c: Buffer[]) => tlv(0xa0 | n, ...c);

function oid(texto: string): Buffer {
  const p = texto.split('.').map(Number);
  const bytes: number[] = [40 * p[0]! + p[1]!];
  for (const n of p.slice(2)) {
    const grupo: number[] = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) grupo.unshift((v & 0x7f) | 0x80);
    bytes.push(...grupo);
  }
  return tlv(0x06, Buffer.from(bytes));
}

const OID = {
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  sha256: '2.16.840.1.101.3.4.2.1',
  rsa: '1.2.840.113549.1.1.1',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingTime: '1.2.840.113549.1.9.5',
};

/** Lee un elemento DER en `pos`: devuelve la posición de su contenido y dónde termina. */
function leer(b: Buffer, pos: number): { tag: number; inicio: number; fin: number } {
  const tag = b[pos]!;
  let n = b[pos + 1]!;
  let inicio = pos + 2;
  if (n & 0x80) {
    const k = n & 0x7f;
    n = 0;
    for (let i = 0; i < k; i++) n = n * 256 + b[inicio + i]!;
    inicio += k;
  }
  if (inicio + n > b.length) throw new Error('Certificado con formato inválido');
  return { tag, inicio, fin: inicio + n };
}

/** Emisor y número de serie del certificado, tal cual vienen en él (DER), para identificar al firmante. */
export function emisorYSerie(certDer: Buffer): Buffer {
  const cert = leer(certDer, 0);
  const tbs = leer(certDer, cert.inicio);
  let p = tbs.inicio;
  let e = leer(certDer, p);
  if (e.tag === 0xa0) { p = e.fin; e = leer(certDer, p); } // versión
  const serie = certDer.subarray(p, e.fin);
  p = e.fin;
  p = leer(certDer, p).fin; // algoritmo de firma
  const emisor = leer(certDer, p);
  return secuencia(certDer.subarray(p, emisor.fin), serie);
}

function horaUtc(d: Date): Buffer {
  const dos = (n: number) => String(n).padStart(2, '0');
  const t = `${dos(d.getUTCFullYear() % 100)}${dos(d.getUTCMonth() + 1)}${dos(d.getUTCDate())}${dos(d.getUTCHours())}${dos(d.getUTCMinutes())}${dos(d.getUTCSeconds())}Z`;
  return tlv(0x17, Buffer.from(t, 'ascii'));
}

/** Certificado PEM → DER (el primero si viene la cadena). */
export function pemADer(pem: string): Buffer {
  const m = /-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/.exec(pem);
  if (!m) throw new Error('El certificado de ARCA no es un PEM válido');
  return Buffer.from(m[1]!.replace(/\s+/g, ''), 'base64');
}

/**
 * Firma `contenido` y devuelve el CMS en DER con el contenido adentro, el certificado y atributos firmados
 * (tipo de contenido, hora y resumen SHA-256), como pide el WSAA.
 */
export function firmarCms(contenido: Buffer, certPem: string, clavePem: string, ahora: Date = new Date()): Buffer {
  const certDer = pemADer(certPem);
  const clave = createPrivateKey(clavePem);
  if (!new X509Certificate(certDer).checkPrivateKey(clave)) throw new Error('La clave privada de ARCA no corresponde al certificado');
  const algSha = secuencia(oid(OID.sha256), nulo);
  const atributos = [
    secuencia(oid(OID.contentType), conjunto(oid(OID.data))),
    secuencia(oid(OID.signingTime), conjunto(horaUtc(ahora))),
    secuencia(oid(OID.messageDigest), conjunto(octetos(createHash('sha256').update(contenido).digest()))),
  ];
  const firmados = conjuntoOrdenado(...atributos); // se firma como SET (0x31)…
  const firma = createSign('sha256').update(firmados).sign(clave);
  const firmante = secuencia(
    entero(1),
    emisorYSerie(certDer),
    algSha,
    Buffer.concat([Buffer.from([0xa0]), firmados.subarray(1)]), // …y se guarda como [0] IMPLICIT
    secuencia(oid(OID.rsa), nulo),
    octetos(firma),
  );
  const signedData = secuencia(
    entero(1),
    conjunto(algSha),
    secuencia(oid(OID.data), explicito(0, octetos(contenido))),
    tlv(0xa0, certDer),
    conjunto(firmante),
  );
  return secuencia(oid(OID.signedData), explicito(0, signedData));
}

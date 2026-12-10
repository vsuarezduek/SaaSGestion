// QR fiscal de ARCA (RG 4892) como matriz de módulos y como SVG, con qrcode-generator (MIT, sin dependencias). D-064.
import qrcode from 'qrcode-generator';

/** Matriz de módulos (true = oscuro). Corrección de errores M, versión automática. */
export function matrizQr(texto: string): boolean[][] {
  const q = qrcode(0, 'M');
  q.addData(texto, 'Byte');
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, f) => Array.from({ length: n }, (_, c) => q.isDark(f, c)));
}

/** Lado (con margen de 4 módulos) y trazo SVG de los módulos oscuros, para dibujarlo en una página. */
export function trazoQr(texto: string): { lado: number; d: string } {
  const m = matrizQr(texto);
  let d = '';
  m.forEach((fila, y) => fila.forEach((oscuro, x) => { if (oscuro) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
  return { lado: m.length + 8, d };
}

/** SVG del QR (sin scripts, solo rectángulos), con margen de 4 módulos. */
export function svgQr(texto: string, tamano = 120): string {
  const m = matrizQr(texto);
  const n = m.length + 8;
  let d = '';
  m.forEach((fila, y) => fila.forEach((oscuro, x) => { if (oscuro) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${tamano}" height="${tamano}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

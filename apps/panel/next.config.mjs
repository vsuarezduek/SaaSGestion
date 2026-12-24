/** @type {import('next').NextConfig} */
const config = {
  poweredByHeader: false,
  // Permite importar el paquete compartido packages/seguridad (fuera de apps/panel).
  // El logo pesa hasta 1 MB y el comprobante de un pago hasta 4 MB (D-107); el tope de las acciones es 4,5 MB, el máximo que acepta Vercel.
  experimental: { externalDir: true, serverActions: { bodySizeLimit: '4.5mb' } },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};
export default config;

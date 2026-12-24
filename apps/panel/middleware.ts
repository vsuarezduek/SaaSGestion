import { NextResponse, type NextRequest } from 'next/server';

// Pasa la ruta pedida a los layouts (que no la conocen) en el encabezado x-ruta. Lo usa el menú del sistema para que la
// administración de la plataforma vea solo su panel (D-106). No decide permisos: eso se valida en cada página y acción.
export function middleware(req: NextRequest) {
  const h = new Headers(req.headers);
  h.set('x-ruta', req.nextUrl.pathname);
  return NextResponse.next({ request: { headers: h } });
}

export const config = { matcher: ['/((?!_next/|api/|favicon|icon).*)'] };

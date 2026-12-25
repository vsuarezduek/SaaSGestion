import type { ReactNode } from 'react';
import { pruebaGratuitaAbierta } from '../lib/altaPrueba.ts';
import { sesionActual } from '../lib/sesion.ts';
import { crearPruebaAccion } from './prueba/acciones.ts';
import { ahorroAnual, precioRedondo, preciosPublicos, type PreciosPublicos } from '../lib/suscripcion.ts';
import e from './inicio.module.css';
import Logo from './Logo.tsx';
import { MARCA } from '../lib/marca.ts';
import { TERMINOS_VERSION } from '../lib/terminos.ts';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'SaaS Gestión · Sistema de gestión para comercios, con factura electrónica ARCA',
  description:
    'Ventas, cajas, stock, cuentas corrientes y factura electrónica ARCA en un solo sistema. Hecho y usado todos los días en un comercio real. Probalo gratis.',
};

// Íconos de trazo simple (24×24), sin dependencias.
const ICONOS: Record<string, ReactNode> = {
  ventas: <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2M10 21h.01M17 21h.01" />,
  caja: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h3" /></>,
  stock: <><path d="M21 8 12 3 3 8v8l9 5 9-5z" /><path d="m3 8 9 5 9-5M12 13v8" /></>,
  clientes: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>,
  factura: <><path d="M6 2h9l5 5v15H6z" /><path d="M14 2v6h6M9 13h8M9 17h5" /></>,
  precios: <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
  estadisticas: <path d="M3 3v18h18M7 15l4-4 3 3 5-6" />,
  usuarios: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
  escudo: <><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  copia: <><path d="M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z" /><path d="M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>,
  libro: <><path d="M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z" /><path d="M4 17a3 3 0 0 1 3-3h11M9 8h5" /></>,
  bajar: <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />,
  pantalla: <><rect x="2" y="4" width="14" height="10" rx="1.5" /><path d="M6 18h6M9 14v4" /><rect x="17" y="8" width="5" height="11" rx="1" /></>,
  ayuda: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01" /></>,
};

// Lo que gana el comerciante primero; cómo lo hace el sistema, después.
const BENEFICIOS = [
  { icono: 'ventas', titulo: 'Cobrás rápido en el mostrador', texto: 'Buscás el producto al escribir, cobrás con varios medios a la vez y dejás una venta abierta para seguirla después.' },
  { icono: 'factura', titulo: 'Facturás sin salir del sistema', texto: 'Factura electrónica A, B y C y notas de crédito de ARCA con CAE y QR, al cerrar la venta. Y se manda por mail.' },
  { icono: 'caja', titulo: 'Cerrás la caja sin sorpresas', texto: 'Apertura, arqueo y cierre de cada caja, transferencias entre cajas y comisiones de cada medio de pago.' },
  { icono: 'stock', titulo: 'No te quedás sin mercadería', texto: 'Stock mínimo e ideal, alertas, historial de cada producto, recetas que descuentan insumos y el pedido armado.' },
  { icono: 'clientes', titulo: 'Sabés quién te debe y a quién le debés', texto: 'Cuentas corrientes de clientes y proveedores al día, con recibos, órdenes de pago y notas de crédito.' },
  { icono: 'precios', titulo: 'Actualizás precios en minutos', texto: 'Varias listas, aumentos masivos y costos que se actualizan al cargar la factura del proveedor.' },
  { icono: 'estadisticas', titulo: 'Ves qué te deja ganancia', texto: 'Qué se vende, cuánto se gana y cómo vienen las cajas, por día, mes, rubro o producto.' },
  { icono: 'usuarios', titulo: 'Tu equipo ve solo lo suyo', texto: 'Cada persona con su usuario o PIN y sus permisos: quién ve costos, quién abre cajas, quién cambia precios.' },
];

// Capturas del sistema real con un comercio de ejemplo (datos inventados, nunca de un comercio que usa el sistema).
const CAPTURAS = [
  { src: '/portada/venta.jpg', alt: 'Pantalla de nueva venta con productos, medios de pago y total', titulo: 'Una venta', texto: 'Productos, descuento, varios medios de pago y el comprobante, en una sola pantalla.' },
  { src: '/portada/producto.jpg', alt: 'Ficha de un producto con precios por lista, costo y stock', titulo: 'Un producto', texto: 'Costo, precio en cada lista, utilidad, stock y su historial.' },
  { src: '/portada/caja.jpg', alt: 'Resumen de las cajas con saldos y movimientos', titulo: 'Las cajas', texto: 'Cuánto hay en cada caja y cada movimiento que la explica, con las comisiones de cada medio.' },
  { src: '/portada/estadisticas.jpg', alt: 'Estadísticas del mes con ventas, ticket promedio, ganancia y gráfico por día', titulo: 'Las estadísticas', texto: 'Ventas, ticket promedio, ganancia y margen, día por día.' },
];

const PREGUNTAS = [
  { p: '¿Necesito tarjeta para probarlo?', r: 'No. Creás tu comercio con un correo y una contraseña y lo usás en el momento. Recién al terminar la prueba elegís si seguís.' },
  { p: '¿Qué pasa cuando termina la prueba?', r: 'Te avisamos por mail 15 días antes. Si querés seguir, elegís el plan mensual o anual y pagás por transferencia desde «Mi suscripción». Tus datos quedan como estaban.' },
  { p: '¿Tengo que cargar todo de nuevo?', r: 'No. Importás productos, clientes y proveedores desde una planilla (CSV de Excel), con los saldos de cuenta corriente. Antes de guardar ves una vista previa con lo que se crea, lo que cambia y las filas con problemas.' },
  { p: '¿Hace factura electrónica de ARCA?', r: 'Sí: facturas A, B y C y notas de crédito con CAE y QR, a nombre de tu CUIT. Delegás el servicio desde la página de ARCA, sin compartir tu clave fiscal ni generar certificados.' },
  { p: '¿Funciona en el celular?', r: 'Sí. Funciona en el navegador de la computadora, la tablet o el celular. No hay que instalar nada.' },
  { p: '¿Mis datos están seguros?', r: 'Cada comercio tiene sus datos aislados en la base, con permisos validados en el servidor. Hacemos copias de seguridad periódicas y podés exportar tus productos, clientes y listas a planilla cuando quieras.' },
  { p: '¿Puedo dar de baja cuando quiera?', r: 'Sí, sin permanencia ni penalidad. La baja rige al final del período pago y podés pedir una exportación completa de tus datos.' },
  { p: '¿Cómo pido ayuda?', r: 'Desde el mismo sistema, en Soporte, o por mail. Te responde quien lo desarrolla, en días hábiles.' },
  { p: '¿Y la tienda online?', r: 'Está en camino, conectada al mismo stock y a las mismas listas de precios.' },
];

const INCLUYE = [
  'Ventas, cajas, stock y recetas',
  'Factura electrónica ARCA',
  'Cuentas corrientes de clientes y proveedores',
  'Compras y listas de precios',
  'Estadísticas',
  'Usuarios con permisos',
  'Comprobantes por mail desde tu casilla',
  'Importación de planillas',
  'Soporte por el sistema y por mail',
];

function Icono({ nombre, tamano = 22 }: { nombre: string; tamano?: number }) {
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONOS[nombre]}
    </svg>
  );
}

function Navegador({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`${e.navegador} ${className ?? ''}`}>
      <div className={e.navegadorBarra}><span /><span /><span /><i>{MARCA.webCorta}</i></div>
      {children}
    </div>
  );
}

export default async function Inicio({ searchParams }: { searchParams: Promise<{ prueba?: string }> }) {
  const sp = await searchParams;
  const sesion = await sesionActual();
  const abierta = pruebaGratuitaAbierta();
  // Precios y plazo de la prueba salen de Plataforma → Pagos (D-107, D-108). Si la base no responde, la página sale igual.
  const precios: PreciosPublicos | null = await preciosPublicos().catch(() => null);
  const meses = precios?.mesesPrueba ?? null;
  const mesesTexto = meses ? `${meses} ${meses === 1 ? 'mes' : 'meses'}` : null;
  const ahorro = precios ? ahorroAnual(precios) : null;
  const errorPrueba = sp.prueba ? sp.prueba.slice(0, 200) : null;
  const llamado = mesesTexto ? `Probalo gratis ${mesesTexto}` : 'Probalo gratis';

  return (
    <div className={e.pagina}>
      <header className={e.encabezado}>
        <div className={e.contenedor}>
          <a href="#" className={e.marca}>
            <Logo tamano={36} id="logo-encabezado" /> SaaS Gestión
          </a>
          <nav className={e.nav}>
            <a href="#funciones">Qué hace</a>
            <a href="#pasarte">Pasarte</a>
            <a href="#precios">Precios</a>
            <a href="#preguntas">Preguntas</a>
            {sesion ? (
              <a href="/panel" className={e.enlaceIngresar}>Ir a mi panel</a>
            ) : (
              <a href="/ingresar" className={e.enlaceIngresar}>Ingresar</a>
            )}
            <a href="#prueba" className={e.botonChico}>Probar gratis</a>
          </nav>
        </div>
      </header>

      <section className={e.portada}>
        <div className={e.marcaAgua} aria-hidden="true">
          <Logo tamano={820} id="logo-marca-agua" />
        </div>
        <div className={e.contenedor}>
          <div>
            <span className={e.etiqueta}>Hecho y usado todos los días en un comercio real</span>
            <h1 className={e.titulo}>
              Nació detrás de un mostrador. Por eso <em>resuelve</em> el tuyo.
            </h1>
            <p className={e.bajada}>
              Ventas, cajas, stock, cuentas corrientes y factura electrónica ARCA en un solo sistema. Lo hicimos para administrar
              nuestro propio comercio y lo seguimos usando cada día.
            </p>
            <div className={e.acciones}>
              <a href="#prueba" className={e.botonPrincipal}>{llamado}</a>
              <a href="#video" className={e.botonSecundario}>Ver el video</a>
            </div>
            <p className={e.notaChica}>Sin tarjeta · Sin instalar nada · Traés tus planillas</p>
          </div>

          <div className={e.captura}>
            <Navegador>
              <img src={CAPTURAS[0]!.src} alt={CAPTURAS[0]!.alt} width={1120} height={760} />
            </Navegador>
            <Navegador className={e.capturaChica}>
              <img src={CAPTURAS[2]!.src} alt={CAPTURAS[2]!.alt} width={1120} height={760} />
            </Navegador>
          </div>
        </div>
      </section>

      <div className={e.franja}>
        <div className={e.contenedor}>
          {['Ventas', 'Cajas', 'Stock y recetas', 'Factura electrónica ARCA', 'Cuentas corrientes', 'Compras', 'Listas de precios', 'Estadísticas', 'Usuarios y permisos', 'Comprobantes por mail', 'Importación de planillas'].map((m) => (
            <span key={m} className={e.modulo}>{m}</span>
          ))}
        </div>
      </div>

      <section id="funciones" className={e.seccion}>
        <div className={e.contenedor}>
          <h2 className={e.seccionTitulo}>Lo que ganás desde el primer día</h2>
          <p className={e.seccionBajada}>
            Todo lo que pasa en tu comercio, de la venta al cierre de caja, conectado: lo que vendés baja el stock, mueve la caja y
            actualiza la cuenta del cliente.
          </p>
          <div className={e.funciones}>
            {BENEFICIOS.map((f) => (
              <div key={f.titulo} className={e.funcion}>
                <div className={e.icono}><Icono nombre={f.icono} /></div>
                <h3>{f.titulo}</h3>
                <p>{f.texto}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={`${e.seccion} ${e.seccionAlterna}`}>
        <div className={e.contenedor}>
          <h2 className={e.seccionTitulo}>Así se ve por dentro</h2>
          <p className={e.seccionBajada}>
            Un recorrido de poco más de un minuto: una venta, el stock, una cuenta corriente, las estadísticas y la factura ARCA.
            Sistema real, con un comercio de ejemplo.
          </p>
          <div id="video" className={e.video}>
            <Navegador>
              <video controls preload="none" poster="/portada/recorrido.jpg" width={1280} height={720} playsInline>
                <source src="/portada/recorrido.mp4" type="video/mp4" />
              </video>
            </Navegador>
          </div>
          <div className={e.galeria}>
            {CAPTURAS.map((c) => (
              <figure key={c.src} className={e.figura}>
                <Navegador>
                  <img src={c.src} alt={c.alt} width={1120} height={760} loading="lazy" />
                </Navegador>
                <figcaption><b>{c.titulo}.</b> {c.texto}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      <section className={e.seccion}>
        <div className={`${e.contenedor} ${e.destacado}`}>
          <div>
            <span className={e.etiqueta}>Un sistema que nació de una necesidad real</span>
            <blockquote className={e.cita}>
              “Antes de ser un software, SaaS Gestión fue la herramienta que necesitábamos para administrar nuestro propio comercio.
              Lo desarrollamos para resolver problemas concretos del día a día y lo seguimos usando en nuestra operación.”
              <footer>Quienes hacemos SaaS Gestión, desde Mendoza</footer>
            </blockquote>
          </div>
          <div>
            <h2 className={e.seccionTitulo}>Probado en el mostrador, no en una oficina</h2>
            <ul className={e.tildes}>
              <li>Cada función nació de un problema que tuvimos: cerrar la caja, saber qué pedir, cobrarle a un cliente con cuenta.</li>
              <li>Lo usamos todos los días para vender, facturar y comprar. Si algo molesta, lo sufrimos primero y lo arreglamos.</li>
              <li>Nombres de cajas, medios de pago, comisiones, listas y datos extras: todo se configura, nada viene fijo.</li>
              <li>Hecho en Mendoza y en español de acá. Cuando escribís, te responde quien lo hace.</li>
            </ul>
          </div>
        </div>
      </section>

      <section id="pasarte" className={`${e.seccion} ${e.seccionAlterna}`}>
        <div className={e.contenedor}>
          <h2 className={e.seccionTitulo}>Pasarte no es empezar de cero</h2>
          <p className={e.seccionBajada}>
            Lo que tenés en planillas o en otro sistema se trae en minutos. Nada se guarda hasta que lo revisás.
          </p>
          <div className={e.pasos}>
            <div className={e.paso}><h3>Exportá tus planillas</h3><p>Productos, clientes y proveedores, desde Excel u otro sistema, como CSV. O usá nuestra plantilla.</p></div>
            <div className={e.paso}><h3>Revisá la vista previa</h3><p>Ves qué se crea, qué se modifica y qué filas tienen problemas, antes de guardar nada.</p></div>
            <div className={e.paso}><h3>Confirmá y vendé</h3><p>Quedan cargados con precios por lista, stock y los saldos de cuenta corriente con los que arrancás.</p></div>
          </div>
          <p className={e.notaPasarte}>
            ¿Tu planilla es muy distinta o tenés miles de productos? <a href={`mailto:${MARCA.contacto}?subject=Quiero%20pasar%20mis%20datos`}>Escribinos</a> y vemos cómo pasarla.
          </p>
        </div>
      </section>

      <section id="precios" className={e.seccion}>
        <div className={e.contenedor}>
          <h2 className={e.seccionTitulo}>Un solo plan, con todo incluido</h2>
          <p className={e.seccionBajada}>
            {mesesTexto ? `Los primeros ${mesesTexto} son gratis, sin tarjeta. ` : ''}Después elegís cómo pagar. Sin permanencia: das de baja cuando quieras.
          </p>
          <div className={e.precios}>
            {precios ? (
              <>
                <div className={e.plan}>
                  <h3>Mensual</h3>
                  <div className={e.precio}>{precioRedondo(precios.mensual)}<small>/ mes</small></div>
                  <p>Pagás mes a mes.</p>
                  <a href="#prueba" className={`${e.botonSecundario} ${e.planBoton}`}>Empezar gratis</a>
                </div>
                <div className={`${e.plan} ${e.planDestacado}`}>
                  {ahorro && ahorro.meses > 0 ? <span className={e.planCinta}>{ahorro.meses === 1 ? '1 mes' : `${ahorro.meses} meses`} de regalo</span> : null}
                  <h3>Anual</h3>
                  <div className={e.precio}>{precioRedondo(precios.anual)}<small>/ año</small></div>
                  <p>{ahorro ? `Ahorrás ${ahorro.ahorro.replace(/,00$/, '')} frente a doce meses.` : 'Pagás una vez por año.'}</p>
                  <a href="#prueba" className={`${e.botonPrincipal} ${e.planBoton}`}>Empezar gratis</a>
                </div>
              </>
            ) : (
              <div className={e.plan}>
                <h3>Mensual o anual</h3>
                <p>Escribinos a <a href={`mailto:${MARCA.contacto}`}>{MARCA.contacto}</a> y te pasamos el precio vigente.</p>
              </div>
            )}
            <div className={e.incluye}>
              <h3>Incluye</h3>
              <ul className={e.tildes}>
                {INCLUYE.map((i) => <li key={i}>{i}</li>)}
              </ul>
            </div>
          </div>
          <ul className={e.condiciones}>
            <li>Pagás por transferencia y subís el comprobante desde el sistema, en «Mi suscripción».</li>
            <li>Te avisamos por mail antes de que termine la prueba y antes de cada vencimiento.</li>
            <li>Si el precio cambia, te avisamos con 30 días de anticipación.</li>
            <li>Condiciones completas en los <a href="/terminos">términos y condiciones</a>.</li>
          </ul>
        </div>
      </section>

      <section className={`${e.seccion} ${e.seccionAlterna}`}>
        <div className={e.contenedor}>
          <h2 className={e.seccionTitulo}>Tranquilo con tus datos</h2>
          <p className={e.seccionBajada}>Tu información es de tu comercio. La cuidamos como cuidamos la nuestra.</p>
          <div className={e.confianza}>
            <div><Icono nombre="escudo" tamano={26} /><h3>Datos aislados</h3><p>Cada comercio tiene su información separada en la base, y cada permiso se valida en el servidor.</p></div>
            <div><Icono nombre="libro" tamano={26} /><h3>Nada se borra</h3><p>Caja, stock y cuentas corrientes son libros: para corregir se hace un movimiento inverso, que queda registrado.</p></div>
            <div><Icono nombre="copia" tamano={26} /><h3>Copias de seguridad</h3><p>Hacemos copias periódicas de la base, y la conexión al sistema va siempre cifrada.</p></div>
            <div><Icono nombre="bajar" tamano={26} /><h3>Tus datos, a planilla</h3><p>Exportás productos, clientes, listas de precios y estadísticas cuando quieras.</p></div>
            <div><Icono nombre="pantalla" tamano={26} /><h3>Donde estés</h3><p>Computadora, tablet o celular, desde el navegador. Sin instalar nada y con todo tu equipo.</p></div>
            <div><Icono nombre="ayuda" tamano={26} /><h3>Soporte de verdad</h3><p>Consultas desde el sistema o por mail. Te responde quien lo desarrolla.</p></div>
          </div>
        </div>
      </section>

      <section id="prueba" className={e.seccion}>
        <div className={`${e.contenedor} ${e.alta}`}>
          <div>
            <h2 className={e.seccionTitulo}>Empezá hoy con tu comercio</h2>
            <p className={e.seccionBajada}>
              {mesesTexto ? `${mesesTexto[0]!.toUpperCase()}${mesesTexto.slice(1)} gratis, sin tarjeta. ` : 'Gratis y sin tarjeta. '}
              En un minuto estás adentro, como administrador.
            </p>
            <ul className={e.tildes}>
              <li>Tu comercio queda creado al instante, con cajas y medios de pago listos.</li>
              <li>Importás tus productos y clientes cuando quieras.</li>
              <li>Sumás a tu equipo con su usuario o PIN.</li>
            </ul>
          </div>
          <div className={`${e.tarjeta} ${e.tarjetaDestacada}`}>
            <h3>Creá tu cuenta gratis</h3>
            {errorPrueba ? <div className={e.error} role="alert">{errorPrueba}</div> : null}
            {abierta ? (
              <form action={crearPruebaAccion}>
                <div className={e.campos}>
                  <label className={`${e.campo} ${e.campoAncho}`}>
                    Nombre del comercio
                    <input name="nombre" required maxLength={80} autoComplete="organization" placeholder="Ej.: Almacén Don José" />
                  </label>
                  <label className={`${e.campo} ${e.campoAncho}`}>
                    Tu nombre
                    <input name="nombreAdmin" required maxLength={80} autoComplete="name" />
                  </label>
                  <label className={`${e.campo} ${e.campoAncho}`}>
                    Correo
                    <input name="email" type="email" required maxLength={200} autoComplete="email" />
                  </label>
                  <label className={`${e.campo} ${e.campoAncho}`}>
                    Contraseña (mínimo 8 caracteres)
                    <input name="contrasena" type="password" required minLength={8} maxLength={200} autoComplete="new-password" />
                  </label>
                </div>
                <input type="hidden" name="terminos" value={TERMINOS_VERSION} />
                <div className={e.trampa} aria-hidden="true">
                  <label>No completar <input name="sitio_web" tabIndex={-1} autoComplete="off" /></label>
                </div>
                <label className={e.casilla}>
                  <input type="checkbox" name="acepta" value="si" required />
                  <span>
                    Acepto los <a href="/terminos" target="_blank" rel="noopener">términos y condiciones</a>, incluidas las de la prueba.
                  </span>
                </label>
                <button type="submit" className={`${e.botonPrincipal} ${e.formBoton}`}>Crear mi comercio</button>
                <p className={e.ayuda}>¿Ya tenés cuenta? <a href="/ingresar">Ingresá acá</a>.</p>
              </form>
            ) : (
              <div className={e.cerrado}>
                Estamos abriendo las altas de a poco. Si querés probarlo con tu comercio,{' '}
                <a href={`mailto:${MARCA.contacto}`}>escribinos</a> y te damos acceso.
              </div>
            )}
          </div>
        </div>
      </section>

      <section id="preguntas" className={`${e.seccion} ${e.seccionAlterna}`}>
        <div className={e.contenedor}>
          <h2 className={e.seccionTitulo}>Preguntas frecuentes</h2>
          <div className={e.preguntas} style={{ marginTop: 28 }}>
            {PREGUNTAS.map((q) => (
              <details key={q.p}>
                <summary>{q.p}</summary>
                <p>{q.r}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className={e.cierre}>
        <div className={e.contenedor}>
          <h2>Ordená tu comercio con el sistema que usamos en el nuestro.</h2>
          <a href="#prueba" className={e.botonBlanco}>{llamado}</a>
        </div>
      </section>

      <footer className={e.pie}>
        <div className={e.contenedor}>
          <span className={e.pieMarca}>
            <Logo tamano={28} id="logo-pie" /> © {new Date().getFullYear()} SaaS Gestión · Mendoza, Argentina
          </span>
          <span>
            <a href={`mailto:${MARCA.contacto}`}>{MARCA.contacto}</a> · <a href="#prueba">Probar gratis</a> · <a href="/ingresar">Ingresar</a> · <a href="/terminos">Términos y condiciones</a>
            {process.env.VERCEL_ENV === 'production' ? null : <> · <a href="/diagnostico">Diagnóstico</a></>}
          </span>
        </div>
      </footer>
    </div>
  );
}

import type { ReactNode } from 'react';
import { RUBROS, pruebaGratuitaAbierta } from '../lib/altaPrueba.ts';
import { sesionActual } from '../lib/sesion.ts';
import { ingresarAccion } from './ingresar/acciones.ts';
import { crearPruebaAccion } from './prueba/acciones.ts';
import { mesesDePrueba } from '../lib/suscripcion.ts';
import e from './inicio.module.css';
import Logo from './Logo.tsx';
import { MARCA } from '../lib/marca.ts';
import { TERMINOS_VERSION } from '../lib/terminos.ts';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'SaaS Gestión · Sistema de gestión para comercios',
  description:
    'Ventas, cajas, stock, clientes, proveedores y cuentas corrientes en un solo lugar. Creá tu comercio y probalo gratis.',
};

// Íconos de trazo simple (24×24), sin dependencias.
const ICONOS: Record<string, ReactNode> = {
  ventas: <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2M10 21h.01M17 21h.01" />,
  caja: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h3" /></>,
  stock: <><path d="M21 8 12 3 3 8v8l9 5 9-5z" /><path d="m3 8 9 5 9-5M12 13v8" /></>,
  clientes: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>,
  compras: <><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" /><path d="M3 6h18M16 10a4 4 0 0 1-8 0" /></>,
  precios: <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
  estadisticas: <path d="M3 3v18h18M7 15l4-4 3 3 5-6" />,
  usuarios: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
};

const FUNCIONES = [
  { icono: 'ventas', titulo: 'Ventas ágiles', texto: 'Buscá productos al escribir, cobrá con varios medios a la vez y dejá ventas abiertas para seguir después.' },
  { icono: 'caja', titulo: 'Cajas claras', texto: 'Apertura, cierre con arqueo, transferencias y retenciones de cada medio de pago. Todo queda registrado.' },
  { icono: 'stock', titulo: 'Stock y recetas', texto: 'Stock mínimo e ideal, alertas, historial de cada producto y elaboración con recetas que descuentan insumos.' },
  { icono: 'clientes', titulo: 'Cuentas corrientes', texto: 'Clientes y proveedores con saldo al día, recibos, órdenes de pago y notas de crédito.' },
  { icono: 'compras', titulo: 'Compras', texto: 'Cargá facturas de proveedores, actualizá costos y armá el pedido de mercadería que falta.' },
  { icono: 'precios', titulo: 'Listas de precios', texto: 'Varias listas, cambios masivos de precios e impresión o PDF para tus clientes y distribuidores.' },
  { icono: 'estadisticas', titulo: 'Estadísticas', texto: 'Qué se vende, cuánto se gana y cómo vienen las cajas, por día, mes o rubro.' },
  { icono: 'usuarios', titulo: 'Tu equipo, con permisos', texto: 'Cada persona con su usuario o PIN y solo lo que le toca ver. Comprobantes por mail desde tu casilla.' },
];

const PREGUNTAS = [
  { p: '¿Necesito tarjeta para probarlo?', r: 'No. Creás tu comercio con un correo y una contraseña, y empezás a usarlo en el momento.' },
  { p: '¿Puedo traer mis productos y clientes?', r: 'Sí. Desde Ajustes → Importar subís una planilla, ves una vista previa y confirmás.' },
  { p: '¿Mis datos están separados de los de otros comercios?', r: 'Sí. Cada comercio tiene sus datos aislados en la base, y los permisos de cada usuario se validan en el servidor.' },
  { p: '¿Funciona en la computadora y en el celular?', r: 'Sí, funciona en el navegador. No hay que instalar nada.' },
  { p: '¿Hace factura electrónica?', r: 'Está en camino. Hoy emite comprobantes internos y los envía por mail.' },
  { p: '¿Y la tienda online?', r: 'También está en camino, conectada al mismo stock y a las mismas listas de precios.' },
];

function Icono({ nombre }: { nombre: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONOS[nombre]}
    </svg>
  );
}

export default async function Inicio({ searchParams }: { searchParams: Promise<{ prueba?: string }> }) {
  const sp = await searchParams;
  const sesion = await sesionActual();
  const abierta = pruebaGratuitaAbierta();
  // El plazo de la prueba se informa al momento del alta (términos, punto 3; D-107).
  const meses = await mesesDePrueba().catch(() => null);
  const plazo = meses ? `${meses} ${meses === 1 ? 'mes' : 'meses'} gratis, sin medios de pago. ` : '';
  const errorPrueba = sp.prueba ? sp.prueba.slice(0, 200) : null;

  return (
    <div className={e.pagina}>
      <header className={e.encabezado}>
        <div className={e.contenedor}>
          <a href="#" className={e.marca}>
            <Logo tamano={36} id="logo-encabezado" /> SaaS Gestión
          </a>
          <nav className={e.nav}>
            <a href="#funciones">Qué hace</a>
            <a href="#como">Cómo empezar</a>
            <a href="#preguntas">Preguntas</a>
            {sesion ? (
              <a href="/panel" className={e.botonIngresar}>Ir a mi panel</a>
            ) : (
              <a href="#ingresar" className={e.botonIngresar}>Ingresar</a>
            )}
          </nav>
        </div>
      </header>

      <section className={e.portada}>
        <div className={e.marcaAgua} aria-hidden="true">
          <Logo tamano={820} id="logo-marca-agua" />
        </div>
        <div className={e.contenedor}>
          <div>
            <span className={e.etiqueta}>Sistema de gestión para comercios</span>
            <h1 className={e.titulo}>
              Tu comercio, <em>ordenado</em> en un solo lugar.
            </h1>
            <p className={e.bajada}>
              Ventas, cajas, stock, clientes y proveedores, con cuentas corrientes y listas de precios. Hecho dentro de un comercio
              real, para que el día a día sea más simple.
            </p>
            <div className={e.acciones}>
              <a href="#prueba" className={e.botonPrincipal}>Probalo gratis</a>
              <a href="#ingresar" className={e.botonSecundario}>Ya tengo cuenta</a>
            </div>
            <p className={e.notaChica}>Sin tarjeta · Sin instalar nada · Lo configurás a tu gusto</p>
          </div>

          <div className={e.maqueta} aria-hidden="true">
            <div className={e.maquetaBarra}><span /><span /><span /></div>
            <div className={e.maquetaFila}>
              <div className={e.dato}><div className={e.datoEtiqueta}>Ventas de hoy</div><div className={e.datoValor}>$ 486.300<small>+12%</small></div></div>
              <div className={e.dato}><div className={e.datoEtiqueta}>Tickets</div><div className={e.datoValor}>58</div></div>
              <div className={e.dato}><div className={e.datoEtiqueta}>En caja</div><div className={e.datoValor}>$ 212.940</div></div>
            </div>
            <div className={e.grafico}>
              {[42, 58, 50, 72, 64, 88, 76, 95, 70, 84].map((h, i) => <span key={i} style={{ height: `${h}%` }} />)}
            </div>
            <div className={e.lista}>
              <div className={e.listaFila}><span>Venta #2481 · Lucía M.</span><b>$ 18.450</b></div>
              <div className={e.listaFila}><span>Recibo · Almacén Don José</span><span className={e.pastilla}>Cuenta corriente</span></div>
              <div className={e.listaFila}><span>Yerba orgánica 1 kg</span><span className={`${e.pastilla} ${e.pastillaAlerta}`}>Stock bajo</span></div>
            </div>
          </div>
        </div>
      </section>

      <div className={e.franja}>
        <div className={e.contenedor}>
          <span><b>Multi-comercio:</b> cada negocio con sus datos aislados</span>
          <span><b>Libros que no se borran:</b> cada corrección queda registrada</span>
          <span><b>Hecho en Mendoza</b>, en español de acá</span>
        </div>
      </div>

      <section id="funciones" className={e.seccion}>
        <div className={e.contenedor}>
          <h2 className={e.seccionTitulo}>Todo lo que pasa en el mostrador, en orden</h2>
          <p className={e.seccionBajada}>
            Desde la venta hasta el cierre de caja, pasando por el stock y las cuentas de clientes y proveedores.
          </p>
          <div className={e.funciones}>
            {FUNCIONES.map((f) => (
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
        <div className={`${e.contenedor} ${e.destacado}`}>
          <blockquote className={e.cita}>
            “Lo armamos para nuestro propio almacén natural, porque ninguna planilla ni sistema nos cerraba. Hoy lo usamos todos los días.”
            <footer>Quienes hacemos SaaS Gestión, desde Mendoza</footer>
          </blockquote>
          <div>
            <h2 className={e.seccionTitulo}>Pensado por un comercio, para comercios</h2>
            <ul className={e.tildes}>
              <li>Cada caja, saldo y movimiento de stock queda registrado. Para corregir se hace un movimiento inverso, nunca se borra.</li>
              <li>Los permisos se definen por persona: quién ve costos, quién abre cajas, quién cambia precios.</li>
              <li>Nombres de cajas, medios de pago, comisiones, listas y datos extras: todo se configura, nada viene fijo.</li>
              <li>Importás tus planillas y arrancás con tus saldos iniciales.</li>
            </ul>
          </div>
        </div>
      </section>

      <section id="como" className={e.seccion}>
        <div className={e.contenedor}>
          <h2 className={e.seccionTitulo}>Empezá en tres pasos</h2>
          <p className={e.seccionBajada}>No hace falta instalar nada ni hablar con nadie para probarlo.</p>
          <div className={e.pasos}>
            <div className={e.paso}><h3>Creá tu comercio</h3><p>Nombre, rubro, tu correo y una contraseña. En un minuto estás adentro.</p></div>
            <div className={e.paso}><h3>Configuralo a tu gusto</h3><p>Cargá tus cajas, medios de pago, listas de precios y usuarios. Importá productos y clientes.</p></div>
            <div className={e.paso}><h3>Vendé</h3><p>Usalo en el mostrador desde la computadora o el celular, con todo tu equipo.</p></div>
          </div>
        </div>
      </section>

      <section id="prueba" className={`${e.seccion} ${e.seccionAlterna}`}>
        <div className={e.contenedor}>
          <h2 className={e.seccionTitulo}>Probalo con tu comercio</h2>
          <p className={e.seccionBajada}>Creá tu cuenta gratis o, si ya tenés una, ingresá.</p>
          <div className={e.alta}>
            <div className={`${e.tarjeta} ${e.tarjetaDestacada}`}>
              <h3>Prueba gratuita</h3>
              <p>{plazo}Tu comercio queda creado al instante y vos como administrador.</p>
              {errorPrueba ? <div className={e.error} role="alert">{errorPrueba}</div> : null}
              {abierta ? (
                <form action={crearPruebaAccion}>
                  <div className={e.campos}>
                    <label className={`${e.campo} ${e.campoAncho}`}>
                      Nombre del comercio
                      <input name="nombre" required maxLength={80} autoComplete="organization" placeholder="Ej.: Almacén Don José" />
                    </label>
                    <label className={`${e.campo} ${e.campoAncho}`}>
                      Rubro
                      <select name="rubro" defaultValue="">
                        <option value="" disabled>Elegí uno</option>
                        {RUBROS.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </label>
                    <label className={e.campo}>
                      Tu nombre
                      <input name="nombreAdmin" required maxLength={80} autoComplete="name" />
                    </label>
                    <label className={e.campo}>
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
                      Leí y acepto los <a href="/terminos" target="_blank" rel="noopener">términos y condiciones</a>. Entiendo que es una
                      prueba de un sistema en desarrollo, que los datos que cargo y los comprobantes que emito son responsabilidad de mi
                      comercio, y que debo guardar copia de lo que necesite.
                    </span>
                  </label>
                  <button type="submit" className={`${e.botonPrincipal} ${e.formBoton}`}>Crear mi comercio</button>
                  <p className={e.ayuda}>Al terminar te mostramos el identificador de tu comercio: lo vas a usar para ingresar.</p>
                </form>
              ) : (
                <div className={e.cerrado}>
                  Estamos abriendo las altas de a poco. Si querés probarlo con tu comercio, escribinos y te damos acceso.
                </div>
              )}
            </div>

            <div id="ingresar" className={e.tarjeta}>
              <h3>Ingresar</h3>
              <p>Con el identificador de tu comercio, tu correo y tu contraseña.</p>
              <form action={ingresarAccion}>
                <div className={e.campos}>
                  <label className={`${e.campo} ${e.campoAncho}`}>
                    Comercio (identificador)
                    <input name="comercio" required autoComplete="organization" autoCapitalize="none" placeholder="ej.: almacen-don-jose" />
                  </label>
                  <label className={`${e.campo} ${e.campoAncho}`}>
                    Correo
                    <input name="email" type="email" required autoComplete="username" />
                  </label>
                  <label className={`${e.campo} ${e.campoAncho}`}>
                    Contraseña
                    <input name="contrasena" type="password" required autoComplete="current-password" />
                  </label>
                </div>
                <div style={{ height: 16 }} />
                <button type="submit" className={`${e.botonSecundario} ${e.formBoton}`}>Ingresar</button>
              </form>
            </div>
          </div>
        </div>
      </section>

      <section id="preguntas" className={e.seccion}>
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

      <footer className={e.pie}>
        <div className={e.contenedor}>
          <span className={e.pieMarca}>
            <Logo tamano={28} id="logo-pie" /> © {new Date().getFullYear()} SaaS Gestión · Mendoza, Argentina
          </span>
          <span>
            <a href={`mailto:${MARCA.contacto}`}>{MARCA.contacto}</a> · <a href="#prueba">Probar gratis</a> · <a href="#ingresar">Ingresar</a> · <a href="/terminos">Términos y condiciones</a>
            {process.env.VERCEL_ENV === 'production' ? null : <> · <a href="/diagnostico">Diagnóstico</a></>}
          </span>
        </div>
      </footer>
    </div>
  );
}

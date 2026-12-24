// Términos y condiciones del servicio SaaS Gestión (D-069). Texto de la plataforma, no de un comercio.
// Sin dependencias de Next: la página /terminos lo muestra y el alta de prueba registra la versión aceptada.
//
// Cambiar el texto de fondo exige una VERSIÓN NUEVA (fecha AAAA-MM-DD): cada aceptación queda registrada con la
// versión que la persona vio, y un formulario abierto con una versión vieja se rechaza para que vuelva a leer.
import { MARCA } from './marca.ts';

export const TERMINOS_VERSION = '2026-12-24';

export type Seccion = { titulo: string; parrafos: string[] };

const P = MARCA;

export const TERMINOS: Seccion[] = [
  {
    titulo: '1. Partes y objeto',
    parrafos: [
      `Estos términos regulan el uso de ${P.nombre} (${P.webCorta}), un sistema de gestión para comercios que se usa por internet. Lo presta ${P.titular}, CUIT ${P.cuit}, con domicilio en ${P.domicilio} (en adelante, «el Prestador»).`,
      'Se llama «el Comercio» a la persona humana o jurídica que crea una cuenta en el sistema, y «Usuarios» a las personas que el Comercio habilita para usarlo. Quien acepta estos términos declara ser mayor de edad, tener capacidad para contratar y, si actúa por una empresa, estar autorizado a obligarla.',
      'El servicio incluye las funciones que el sistema tenga en cada momento: ventas, cajas, stock, productos, clientes, proveedores, cuentas corrientes, compras, estadísticas, envío de comprobantes por correo y, cuando el Comercio lo configure, la solicitud de comprobantes electrónicos a ARCA. Las funciones pueden cambiar, ampliarse o dejar de ofrecerse.',
    ],
  },
  {
    titulo: '2. Aceptación',
    parrafos: [
      'El Comercio acepta estos términos al marcar la casilla de aceptación y crear su cuenta. Es un contrato por adhesión: el Comercio puede leerlo completo antes de aceptar en esta página, que está siempre disponible, y descargarlo o imprimirlo.',
      'El sistema guarda una constancia de cada aceptación: la versión aceptada, la fecha y hora, el usuario y un dato técnico derivado de la conexión. La versión vigente figura al pie de esta página.',
      'El Comercio contrata el servicio para usarlo en su actividad comercial o profesional. Si en un caso concreto la ley de defensa del consumidor (Ley 24.240) resultara aplicable, el Comercio conserva los derechos irrenunciables que esa ley le reconoce, y estos términos se interpretan de acuerdo con ella.',
    ],
  },
  {
    titulo: '3. Prueba gratuita',
    parrafos: [
      'La prueba gratuita no tiene costo ni pide medios de pago. Dura el plazo que se informe en el sitio al momento del alta; si no se informó un plazo, dura hasta que el Prestador avise su fin por correo con al menos 15 días de anticipación.',
      'Durante la prueba, el servicio se ofrece tal como está y en desarrollo: puede tener errores, cambiar, interrumpirse o perder funciones sin aviso previo. El Comercio no debe usar el sistema como único registro de su información durante la prueba y debe conservar copia de lo que necesite.',
      'Al terminar la prueba, si el Comercio no contrata un plan pago, la cuenta pasa a solo lectura o se suspende. El Comercio puede pedir la exportación de sus datos durante los 30 días siguientes; vencido ese plazo, el Prestador puede eliminarlos.',
    ],
  },
  {
    titulo: '4. Planes pagos',
    parrafos: [
      'Cuando el servicio sea pago, el precio, la moneda, la periodicidad y lo que incluye cada plan se publican en el sitio o se informan antes de contratar. Nada se cobra sin que el Comercio lo acepte de forma expresa.',
      'El Prestador puede actualizar los precios avisando por correo con al menos 30 días de anticipación. Si el Comercio no está de acuerdo, puede dar de baja el servicio antes de que rija el precio nuevo, sin costo.',
      'El pago se hace por transferencia a la cuenta que el sistema informa en «Mi suscripción». El Comercio informa cada pago desde el sistema con su comprobante, y el período queda pago cuando el Prestador confirma que el importe se acreditó. Cada período se suma a continuación del anterior.',
      'Si falta un pago, el Prestador avisa por correo y en el sistema y, pasados 15 días sin regularizar, puede suspender el servicio. Mientras la cuenta está suspendida, un administrador del Comercio puede ingresar solo para informar el pago, y la cuenta se reactiva cuando el Prestador lo confirma. Los datos se conservan para exportarlos durante 30 días desde la suspensión.',
      'El Comercio puede dar de baja el servicio cuando quiera, por el mismo medio por el que lo contrató o escribiendo al correo de contacto. La baja rige al final del período ya pagado, sin penalidad y sin reintegro de períodos en curso, salvo lo que disponga la ley.',
      'Cuando la ley lo reconozca, el Comercio puede arrepentirse de la contratación dentro de los 10 días corridos de haberla hecho, sin costo ni explicación, avisando por el mismo medio o al correo de contacto.',
    ],
  },
  {
    titulo: '5. Cuenta, usuarios y seguridad',
    parrafos: [
      'El Comercio es responsable de los Usuarios que crea, de los permisos que les da, de que mantengan en secreto sus contraseñas y PIN, y de todo lo que se haga en el sistema con esas credenciales. Debe avisar al Prestador apenas sepa de un uso no autorizado.',
      'El Comercio debe cargar datos de contacto verdaderos y mantenerlos al día: el Prestador usa el correo de la cuenta para todos los avisos.',
    ],
  },
  {
    titulo: '6. Responsabilidad del Comercio sobre su negocio y sus datos',
    parrafos: [
      'El sistema es una herramienta. El Comercio decide y es el único responsable de lo que carga y de lo que hace con él: precios, costos, listas, stock, cajas, cuentas corrientes, comprobantes, configuraciones y la información que entrega a sus clientes, proveedores, empleados y organismos.',
      'El Comercio debe revisar los resultados del sistema (saldos, cierres de caja, informes, estadísticas, importes y comprobantes) antes de tomar decisiones o entregarlos a terceros. El sistema no reemplaza el asesoramiento contable, impositivo, legal ni laboral, y el Comercio sigue siendo el único responsable de cumplir con sus obligaciones fiscales, comerciales, laborales y de defensa del consumidor.',
      'Las importaciones de planillas, los cambios masivos de precios y cualquier otra operación que el Comercio o sus Usuarios ejecuten se hacen bajo su responsabilidad, aun cuando el sistema muestre una vista previa.',
    ],
  },
  {
    titulo: '7. Facturación electrónica con ARCA',
    parrafos: [
      `Para emitir comprobantes electrónicos desde el sistema, el Comercio delega por su cuenta, en el Administrador de Relaciones de ARCA, el servicio «Facturación electrónica» al CUIT del Prestador (${P.cuit}) y crea un punto de venta para web services. Esa delegación tiene un único fin: que el sistema transmita a ARCA, con el certificado del Prestador, las solicitudes de autorización (CAE) de los comprobantes que el Comercio o sus Usuarios generan en el sistema. El Comercio puede revocarla en ARCA cuando quiera.`,
      'Todo comprobante electrónico se emite a nombre, por cuenta y bajo la exclusiva responsabilidad del Comercio, que es su único emisor. El Prestador no emite comprobantes propios por el Comercio, no es su agente, representante fiscal, responsable solidario ni sustituto ante ARCA ni ante ningún fisco, y no decide qué comprobante se emite: solo transmite, de forma automática, lo que el Comercio o sus Usuarios generan.',
      'Es responsabilidad exclusiva del Comercio: su condición frente al IVA y demás impuestos; su CUIT, punto de venta, ingresos brutos e inicio de actividades; el tipo y la letra de cada comprobante; los datos del receptor; los conceptos, cantidades, precios, alícuotas, importes y fechas; revisar cada comprobante emitido y corregirlo con nota de crédito cuando corresponda; conservar los comprobantes y registros en los plazos y formas que exija la ley; y declarar y pagar sus impuestos. Se recomienda que el Comercio controle periódicamente lo emitido en «Mis comprobantes» de ARCA.',
      'El Prestador no responde por: rechazos, observaciones, demoras o caídas de los servicios de ARCA; cambios de normativa o de los servicios de ARCA; comprobantes emitidos con datos que cargó o configuró el Comercio; multas, intereses, recargos, ajustes, clausuras ni cualquier otra sanción o reclamo fiscal relacionados con la actividad o los comprobantes del Comercio; ni por el uso que los Usuarios hagan de la facturación mientras la delegación esté vigente.',
      'El Prestador usa la delegación solo para prestar este servicio y guarda su certificado con medidas de seguridad razonables. Al dar de baja el servicio, el Comercio debe revocar la delegación en ARCA; mientras no lo haga, el Prestador no transmitirá comprobantes sin una orden generada por el Comercio en el sistema.',
      'El Comercio mantendrá indemne al Prestador frente a reclamos de ARCA, de otros organismos o de terceros originados en sus comprobantes, sus datos o su actividad, salvo que el daño se deba a dolo o culpa grave del Prestador.',
    ],
  },
  {
    titulo: '8. Comprobantes internos y correos',
    parrafos: [
      'Los comprobantes que el sistema emite sin CAE (remitos, recibos, presupuestos y similares) son documentos internos del Comercio y no reemplazan a los comprobantes fiscales.',
      'Los correos con comprobantes salen de la casilla que el Comercio conecta (Gmail, Outlook u otra). El Comercio es responsable de los destinatarios, del contenido de los correos y de contar con autorización para enviarlos. El Prestador no responde si el proveedor de correo los demora, los rechaza o los marca como no deseados.',
    ],
  },
  {
    titulo: '9. Datos personales',
    parrafos: [
      'Los datos que el Comercio carga sobre sus clientes, proveedores, empleados y otras personas son del Comercio, que es el responsable de esas bases de datos en los términos de la Ley 25.326 de Protección de los Datos Personales: debe tener base legal o consentimiento para tratarlos, informar a sus titulares, atender sus pedidos de acceso, rectificación y supresión e inscribir sus bases cuando corresponda.',
      'El Prestador trata esos datos solo por cuenta del Comercio y para prestar el servicio (artículo 25 de la Ley 25.326): no los usa para otros fines, no los vende ni los cede, los mantiene en reserva y aplica medidas de seguridad razonables. Puede usar proveedores de infraestructura (alojamiento, base de datos, correo) que los procesan con el mismo fin.',
      'Los datos de la persona que crea la cuenta y de los Usuarios se usan para prestar el servicio, comunicarse con el Comercio y cumplir obligaciones legales. Sus titulares pueden pedir acceso, rectificación o supresión escribiendo al correo de contacto.',
      'El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a ellos en forma gratuita a intervalos no inferiores a seis meses, salvo que acredite un interés legítimo al efecto (artículo 14, inciso 3, de la Ley 25.326). La Agencia de Acceso a la Información Pública, órgano de control de la Ley 25.326, atiende las denuncias y reclamos de quienes resulten afectados en sus derechos por incumplimiento de las normas de protección de datos personales.',
    ],
  },
  {
    titulo: '10. Datos del Comercio, copias y exportación',
    parrafos: [
      'La información que el Comercio carga es suya. Puede exportarla desde el sistema en los formatos disponibles, y pedir una exportación completa al dar de baja el servicio, dentro de los plazos de estos términos.',
      'El Prestador hace copias de seguridad periódicas, pero no garantiza que no haya pérdidas. El Comercio debe exportar y guardar copia de la información que necesite conservar, en especial la que la ley le obliga a conservar.',
    ],
  },
  {
    titulo: '11. Disponibilidad y soporte',
    parrafos: [
      'El Prestador hace esfuerzos razonables para que el servicio funcione de forma continua y segura, pero no garantiza que esté libre de errores ni disponible sin interrupciones. Puede haber cortes por mantenimiento, actualizaciones, fallas o causas ajenas.',
      'El servicio depende de terceros que el Prestador no controla (alojamiento, base de datos, proveedores de correo, ARCA, conectividad del Comercio). El Prestador no responde por sus fallas.',
      'El soporte se da por correo, en días hábiles y dentro de lo razonable.',
    ],
  },
  {
    titulo: '12. Limitación de responsabilidad',
    parrafos: [
      'En la máxima medida que permita la ley, el Prestador no responde por lucro cesante, pérdida de ventas o de clientes, pérdida de chance, daños indirectos o consecuenciales, ni por decisiones que el Comercio tome a partir de la información del sistema.',
      'Tampoco responde por daños causados por datos o configuraciones cargados por el Comercio o sus Usuarios, por el uso de las credenciales del Comercio, por servicios de terceros, por caso fortuito o fuerza mayor, ni por accesos indebidos que no se deban a su culpa.',
      'En todos los casos, la responsabilidad total del Prestador frente al Comercio por cualquier causa vinculada al servicio se limita al importe que el Comercio efectivamente le haya pagado por el servicio en los 12 meses anteriores al hecho que originó el reclamo. Durante la prueba gratuita no hay pagos, y el Comercio la usa sabiendo que es un servicio sin costo y en desarrollo.',
      'Nada de lo anterior limita la responsabilidad del Prestador por dolo o culpa grave, ni los derechos que la ley declare irrenunciables (artículos 1743 del Código Civil y Comercial y 37 de la Ley 24.240).',
    ],
  },
  {
    titulo: '13. Uso permitido',
    parrafos: [
      'El Comercio y sus Usuarios se comprometen a usar el sistema de forma lícita y no pueden: usarlo para actividades ilegales, evasión o fraude; intentar acceder a datos de otros comercios o vulnerar su seguridad; copiar, descompilar o revender el sistema; ni sobrecargarlo con accesos automatizados.',
      'Ante un incumplimiento grave, el Prestador puede suspender la cuenta, avisando al Comercio salvo que la urgencia o una orden de autoridad lo impidan.',
    ],
  },
  {
    titulo: '14. Propiedad intelectual',
    parrafos: [
      `El software, el diseño y la marca ${P.nombre} son del Prestador. El Comercio recibe un derecho de uso personal, no exclusivo e intransferible mientras el servicio esté vigente. Las sugerencias que el Comercio envíe pueden usarse para mejorar el sistema sin obligación de pago.`,
    ],
  },
  {
    titulo: '15. Cambios en estos términos y fin del servicio',
    parrafos: [
      'El Prestador puede modificar estos términos. Los cambios se avisan por correo o en el sistema con al menos 30 días de anticipación y se publican con una versión nueva. Si el Comercio no está de acuerdo, puede dar de baja el servicio sin costo antes de que rijan; si sigue usándolo después, se entiende que los acepta. El sistema puede pedir que se acepte la versión nueva para continuar.',
      'El Prestador puede dejar de prestar el servicio avisando con al menos 60 días de anticipación. En ese plazo el Comercio puede exportar sus datos, y no se cobran períodos posteriores al cierre.',
    ],
  },
  {
    titulo: '16. Comunicaciones',
    parrafos: [
      `Las comunicaciones al Comercio se envían al correo de la cuenta y se consideran recibidas al enviarse. Las comunicaciones al Prestador se envían a ${P.contacto}.`,
    ],
  },
  {
    titulo: '17. Ley aplicable y jurisdicción',
    parrafos: [
      'Estos términos se rigen por las leyes de la República Argentina. Ante cualquier conflicto, las partes intentarán primero resolverlo de buena fe por correo. Si no lo logran, se someten a los tribunales ordinarios de la ciudad de Mendoza, salvo que la ley disponga otro fuero de forma irrenunciable.',
      'Si alguna cláusula fuera declarada inválida, el resto sigue vigente.',
    ],
  },
];

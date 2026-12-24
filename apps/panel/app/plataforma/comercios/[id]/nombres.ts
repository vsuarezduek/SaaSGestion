// Nombres legibles de lo que registra la auditoría, para la ficha del comercio en la plataforma.
const ENTIDADES: Record<string, string> = {
  venta: 'Ventas', venta_abierta: 'Ventas abiertas', pedido: 'Pedidos', compra: 'Compras', compra_abierta: 'Compras abiertas',
  caja: 'Cajas', producto: 'Productos', productos: 'Productos', stock: 'Stock', receta: 'Recetas', elaboracion: 'Elaboraciones',
  produccion: 'Producción', cliente: 'Clientes', proveedor: 'Proveedores', recibo: 'Recibos', orden_pago: 'Órdenes de pago',
  nota_credito: 'Notas de crédito', nota_credito_compra: 'Notas de crédito de compra', devolucion_pago: 'Devoluciones',
  cuenta_corriente: 'Cuenta corriente', conciliacion: 'Conciliaciones', sesion: 'Ingresos', usuario: 'Usuarios', empresa: 'Empresa',
  rubro: 'Rubros', dato_extra: 'Datos extras', costos_fijos: 'Costos fijos', iva_en_costo: 'IVA como costo', comentario: 'Comentarios',
  correo_conexion: 'Correo', arca_conexion: 'ARCA', comprobante_arca: 'Facturas ARCA', mercaderia_a_pedir: 'Mercadería a pedir',
  categoria_compra: 'Categorías de compra', consulta: 'Soporte', configuracion_inicial: 'Configuración inicial', comercio: 'Cuenta',
  medio_pago: 'Medios de pago', categoria_cliente: 'Categorías de cliente', lista_precios: 'Listas de precios', aviso_alta: 'Aviso de altas', aviso_consulta: 'Aviso de consultas',
};

const ACCIONES: Record<string, string> = {
  crear: 'alta', modificar: 'cambio', anular: 'anulación', eliminar: 'eliminación', cerrar: 'cierre', cerrada: 'cerrada', abrir: 'apertura',
  reabrir: 'reapertura', ingresar: 'ingreso', ingreso_fallido: 'ingreso fallido', salir: 'salida', registrar: 'registro', revertir: 'reversión',
  importar: 'importación', duplicar: 'duplicado', archivar: 'archivado', transferir: 'transferencia', movimiento: 'movimiento',
  conectar: 'conexión', desconectar: 'desconexión', emitir: 'emisión', enviar: 'envío', error_envio: 'error de envío', escribir: 'mensaje',
  responder: 'respuesta', cambiar_estado: 'cambio de estado', agregar: 'agregado', quitar: 'quitado', ordenar: 'orden',
  marcar_pedir: 'marcado para pedir', desmarcar_pedir: 'desmarcado', descartar: 'descartado', separar_recibo: 'recibo separado', verificar: 'verificación',
};

export const nombreEntidad = (e: string): string => ENTIDADES[e] ?? e.replace(/_/g, ' ');
export const nombreAccion = (a: string): string => ACCIONES[a] ?? a.replace(/_/g, ' ');

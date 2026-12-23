import type { EstadoConsulta } from '../../../lib/plataforma.ts';

export const ESTADO_CONSULTA: Record<EstadoConsulta, { nombre: string; color: string }> = {
  abierta: { nombre: 'Esperando respuesta', color: '#b4571a' },
  respondida: { nombre: 'Respondida', color: '#1c9764' },
  cerrada: { nombre: 'Cerrada', color: '#8a9a93' },
};

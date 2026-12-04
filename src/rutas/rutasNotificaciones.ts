/**
 * @archivo rutasNotificaciones.ts
 * @proyecto Civil Trace
 * @descripcion Ruta /notificaciones: avisos desde la última consulta para las notificaciones
 *   locales de la app (feature 009).
 * @autor Emilio Manuel Esquivel
 * @fecha 03/12/2026
 * @version 1.0.0
 * @historial 03/12/2026 - Emilio Manuel Esquivel - Creación (feature 009, D-39)
 */

// 1. Importaciones
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { verificarToken } from '@/middleware/autenticacion';
import { consultarAvisos } from '@/servicios/servicioNotificaciones';
import { validar } from '@/utilidades/validar';

// 3. Constantes del módulo
const esquemaConsultaAvisos = z.object(
  {
    desde: z.iso.datetime({ error: 'Fecha inválida', offset: true }).optional(),
  },
  { error: 'Datos inválidos' },
);

// 4. Función principal
/**
 * Registra la ruta de avisos (el prefijo /notificaciones lo pone quien la registra).
 *
 * @param app - Instancia de Fastify donde se registra la ruta.
 */
export async function rutasNotificaciones(app: FastifyInstance): Promise<void> {
  app.get('/', { preHandler: [verificarToken] }, async (peticion) => {
    const { desde } = validar(esquemaConsultaAvisos, peticion.query);
    return consultarAvisos(peticion.user, desde ? new Date(desde) : undefined);
  });
}

/**
 * @archivo app.ts
 * @proyecto Civil Trace
 * @descripcion Construye la aplicación Fastify con sus plugins de seguridad y sus rutas.
 * @autor Pedro Ivan Gonzalez Valdez
 * @fecha 20/11/2026
 * @version 1.6.0
 * @historial 23/11/2026 - Emilio Manuel Esquivel - Rutas de asistencia y "motivo" en errores;
 *   registros silenciados en pruebas (feature 001)
 *   24/11/2026 - Emilio Manuel Esquivel - Ruta /actividades/mias (feature 003)
 *   24/11/2026 - Emilio Manuel Esquivel - CORS del portal y rutas /portal y de entregas (feature 004)
 *   25/11/2026 - Emilio Manuel Esquivel - Los ErrorHttp 5xx (correo o portal sin configurar o
 *   caídos) muestran su mensaje; solo los errores inesperados dicen "Error interno del servidor"
 *   03/12/2026 - Emilio Manuel Esquivel - Ruta /notificaciones (feature 009)
 */

// 1. Importaciones
import '@/tipos/fastifyJwt';

import cors from '@fastify/cors';
import fastifyJwt from '@fastify/jwt';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError } from 'fastify';

import { DURACION_TOKEN_ACCESO } from '@/constantes/autenticacion';
import { entorno } from '@/configuracion/entorno';
import { rutasAutenticacion } from '@/rutas/rutasAutenticacion';
import { rutasSalud } from '@/rutas/rutasSalud';
import { rutasEmpresa } from '@/rutas/rutasEmpresa';
import { rutasObras } from '@/rutas/rutasObras';
import { rutasActividades, rutasMisActividades } from '@/rutas/rutasActividades';
import { rutasPruebaAlmacenamiento } from '@/rutas/rutasPruebaAlmacenamiento';
import { rutasPerfil } from '@/rutas/rutasPerfil';
import { rutasAsistencia } from '@/rutas/rutasAsistencia';
import { rutasHorario } from '@/rutas/rutasHorario';
import { rutasEntregas } from '@/rutas/rutasEntregas';
import { rutasPortal } from '@/rutas/rutasPortal';
import { rutasNotificaciones } from '@/rutas/rutasNotificaciones';
import { ENCABEZADO_TOKEN_PORTAL } from '@/constantes/portal';
import { ErrorHttp } from '@/utilidades/errores';

// 3. Constantes del módulo
const LIMITE_TAMANO_PETICION_BYTES = 100 * 1024;
const MAXIMO_PETICIONES_POR_VENTANA = 100;
const VENTANA_LIMITE_PETICIONES = '1 minute';
const CODIGO_ERROR_SERVIDOR = 500;
const CODIGO_DEMASIADAS_PETICIONES = 429;

// 4. Función principal
// En pruebas los registros solo ensucian la salida de Vitest.
function obtenerNivelRegistro(): string {
  if (entorno.NODE_ENV === 'test') {
    return 'silent';
  }
  return entorno.NODE_ENV === 'production' ? 'info' : 'debug';
}

export async function construirApp() {
  const app = Fastify({
    logger: {
      level: obtenerNivelRegistro(),
      redact: ['req.headers.authorization'],
    },
    bodyLimit: LIMITE_TAMANO_PETICION_BYTES,
    trustProxy: true,
  });

  app.setErrorHandler((error: FastifyError, peticion, respuesta) => {
    const codigoEstado = error.statusCode ?? CODIGO_ERROR_SERVIDOR;

    if (codigoEstado >= CODIGO_ERROR_SERVIDOR) {
      peticion.log.error(error);
      // Un ErrorHttp 5xx es un fallo previsto (502/503: el correo no respondió o no está
      // configurado): su mensaje es para el usuario. Cualquier otro error se oculta.
      if (error instanceof ErrorHttp) {
        return respuesta.status(codigoEstado).send({ mensaje: error.message });
      }
      return respuesta
        .status(CODIGO_ERROR_SERVIDOR)
        .send({ mensaje: 'Error interno del servidor' });
    }

    if (codigoEstado === CODIGO_DEMASIADAS_PETICIONES) {
      return respuesta
        .status(CODIGO_DEMASIADAS_PETICIONES)
        .send({ mensaje: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo' });
    }

    const motivo = error instanceof ErrorHttp ? error.motivo : undefined;
    return respuesta
      .status(codigoEstado)
      .send(motivo ? { mensaje: error.message, motivo } : { mensaje: error.message });
  });

  await app.register(helmet);
  // Solo el portal del cliente corre en un navegador; la app móvil no necesita CORS (R-09).
  await app.register(cors, {
    origin: entorno.URL_PORTAL.replace(/\/+$/, ''),
    methods: ['GET', 'POST'],
    allowedHeaders: ['content-type', ENCABEZADO_TOKEN_PORTAL],
  });
  await app.register(rateLimit, {
    max: MAXIMO_PETICIONES_POR_VENTANA,
    timeWindow: VENTANA_LIMITE_PETICIONES,
  });
  await app.register(fastifyJwt, {
    secret: entorno.JWT_SECRETO,
    sign: { expiresIn: DURACION_TOKEN_ACCESO },
  });
  await app.register(rutasSalud);
  await app.register(rutasAutenticacion, { prefix: '/auth' });
  await app.register(rutasEmpresa, { prefix: '/empresa' });
  await app.register(rutasObras, { prefix: '/obras' });
  await app.register(rutasActividades, { prefix: '/obras' });
  await app.register(rutasMisActividades, { prefix: '/actividades' });
  await app.register(rutasPruebaAlmacenamiento, { prefix: '/almacenamiento-prueba' });
  await app.register(rutasPerfil, { prefix: '/perfil' });
  // Sin prefijo: combina rutas /asistencia/* y /obras/:obraId/asistencia/*.
  await app.register(rutasAsistencia);
  await app.register(rutasHorario, { prefix: '/obras' });
  await app.register(rutasEntregas, { prefix: '/obras' });
  await app.register(rutasPortal, { prefix: '/portal' });
  await app.register(rutasNotificaciones, { prefix: '/notificaciones' });
  return app;
}

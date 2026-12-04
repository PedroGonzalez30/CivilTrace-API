/**
 * @archivo servicioNotificaciones.ts
 * @proyecto Civil Trace
 * @descripcion Avisos para las notificaciones locales de la app (feature 009): la app pregunta
 *   cada cierto tiempo qué pasó desde su última consulta y muestra una notificación por aviso.
 *   No hay tabla de notificaciones: los avisos salen de las entregas, evidencias y actividades.
 * @autor Emilio Manuel Esquivel
 * @fecha 03/12/2026
 * @version 1.0.0
 * @historial 03/12/2026 - Emilio Manuel Esquivel - Creación (feature 009, D-39)
 */

// 1. Importaciones
import { prisma } from '@/baseDatos/clientePrisma';
import { EstadoAvance, EstadoEntrega, Rol } from '@/generated/prisma/enums';
import type { DatosTokenAcceso } from '@/tipos/fastifyJwt';

// 2. Tipos e interfaces
export type TipoAviso =
  | 'ENTREGA_ACEPTADA'
  | 'ENTREGA_CON_OBSERVACIONES'
  | 'EVIDENCIA_NUEVA'
  | 'ACTIVIDAD_ASIGNADA'
  | 'EVIDENCIA_APROBADA'
  | 'EVIDENCIA_RECHAZADA';

export interface Aviso {
  // Único por evento: la app lo usa para no mostrar dos veces el mismo aviso.
  id: string;
  tipo: TipoAviso;
  titulo: string;
  mensaje: string;
  obraId: string;
  actividadId: string | null;
  fecha: string;
}

export interface RespuestaAvisos {
  // La app manda este valor como `desde` en la siguiente consulta.
  ahora: string;
  avisos: Aviso[];
}

interface Ventana {
  gt: Date;
  lte: Date;
}

// 3. Constantes del módulo
// Si el teléfono pasó días sin abrir la app, solo se avisa lo de la última semana.
const VENTANA_MAXIMA_MS = 7 * 24 * 60 * 60 * 1000;
const MAXIMO_POR_TIPO = 20;

// 4. Funciones privadas
async function avisosDelDueno(empresaId: string, ventana: Ventana): Promise<Aviso[]> {
  const entregas = await prisma.entrega.findMany({
    where: {
      empresaId,
      respondidaEn: ventana,
      estado: { in: [EstadoEntrega.ACEPTADA, EstadoEntrega.CON_OBSERVACIONES] },
    },
    select: {
      id: true,
      estado: true,
      nombreCliente: true,
      respondidaEn: true,
      obra: { select: { id: true, nombre: true } },
    },
    orderBy: { respondidaEn: 'asc' },
    take: MAXIMO_POR_TIPO,
  });
  return entregas.map((entrega) => {
    const aceptada = entrega.estado === EstadoEntrega.ACEPTADA;
    const cliente = entrega.nombreCliente ?? 'El cliente';
    return {
      id: `entrega:${entrega.id}:${entrega.estado}`,
      tipo: aceptada ? 'ENTREGA_ACEPTADA' : 'ENTREGA_CON_OBSERVACIONES',
      titulo: aceptada ? 'Entrega aceptada' : 'Entrega con observaciones',
      mensaje: aceptada
        ? `${cliente} aceptó la entrega de ${entrega.obra.nombre}.`
        : `${cliente} no aceptó la entrega de ${entrega.obra.nombre} y dejó observaciones.`,
      obraId: entrega.obra.id,
      actividadId: null,
      fecha: (entrega.respondidaEn ?? ventana.lte).toISOString(),
    };
  });
}

async function avisosDelSupervisor(usuario: DatosTokenAcceso, ventana: Ventana): Promise<Aviso[]> {
  const avances = await prisma.avanceActividad.findMany({
    where: {
      empresaId: usuario.empresaId,
      fechaRegistro: ventana,
      registradoPor: { rol: Rol.TRABAJADOR },
      actividad: { obra: { supervisorId: usuario.sub } },
    },
    select: {
      id: true,
      fechaRegistro: true,
      registradoPor: { select: { nombre: true } },
      actividad: {
        select: { id: true, nombre: true, obra: { select: { id: true, nombre: true } } },
      },
    },
    orderBy: { fechaRegistro: 'asc' },
    take: MAXIMO_POR_TIPO,
  });
  return avances.map((avance) => ({
    id: `evidencia:${avance.id}`,
    tipo: 'EVIDENCIA_NUEVA',
    titulo: `Nueva actividad en ${avance.actividad.obra.nombre}`,
    mensaje: `${avance.registradoPor?.nombre ?? 'Un trabajador'} subió una evidencia de «${avance.actividad.nombre}».`,
    obraId: avance.actividad.obra.id,
    actividadId: avance.actividad.id,
    fecha: avance.fechaRegistro.toISOString(),
  }));
}

async function avisosDelTrabajador(usuario: DatosTokenAcceso, ventana: Ventana): Promise<Aviso[]> {
  const [actividades, revisados] = await Promise.all([
    prisma.actividad.findMany({
      where: { empresaId: usuario.empresaId, responsableId: usuario.sub, asignadaEn: ventana },
      select: {
        id: true,
        nombre: true,
        asignadaEn: true,
        obra: { select: { id: true, nombre: true } },
      },
      orderBy: { asignadaEn: 'asc' },
      take: MAXIMO_POR_TIPO,
    }),
    prisma.avanceActividad.findMany({
      where: {
        empresaId: usuario.empresaId,
        registradoPorId: usuario.sub,
        revisadoEn: ventana,
        estado: { in: [EstadoAvance.APROBADO, EstadoAvance.RECHAZADO] },
      },
      select: {
        id: true,
        estado: true,
        revisadoEn: true,
        actividad: { select: { id: true, nombre: true, obraId: true } },
      },
      orderBy: { revisadoEn: 'asc' },
      take: MAXIMO_POR_TIPO,
    }),
  ]);

  const asignadas: Aviso[] = actividades.map((actividad) => ({
    id: `asignada:${actividad.id}:${(actividad.asignadaEn ?? ventana.lte).getTime()}`,
    tipo: 'ACTIVIDAD_ASIGNADA',
    titulo: 'Nueva actividad asignada',
    mensaje: `Te asignaron «${actividad.nombre}» en ${actividad.obra.nombre}.`,
    obraId: actividad.obra.id,
    actividadId: actividad.id,
    fecha: (actividad.asignadaEn ?? ventana.lte).toISOString(),
  }));
  const revisiones: Aviso[] = revisados.map((avance) => {
    const aprobada = avance.estado === EstadoAvance.APROBADO;
    return {
      id: `revision:${avance.id}`,
      tipo: aprobada ? 'EVIDENCIA_APROBADA' : 'EVIDENCIA_RECHAZADA',
      titulo: aprobada ? 'Evidencia aprobada' : 'Evidencia rechazada',
      mensaje: aprobada
        ? `Aprobaron tu evidencia de «${avance.actividad.nombre}».`
        : `Rechazaron tu evidencia de «${avance.actividad.nombre}». Revisa la observación.`,
      obraId: avance.actividad.obraId,
      actividadId: avance.actividad.id,
      fecha: (avance.revisadoEn ?? ventana.lte).toISOString(),
    };
  });
  return [...asignadas, ...revisiones].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

// 5. Funciones públicas
/**
 * Avisos para el usuario entre `desde` y ahora. Sin `desde` (primera consulta del teléfono) no
 * devuelve avisos: solo el instante desde el que se empezará a avisar, para no mandar de golpe
 * todo lo anterior.
 *
 * @param usuario - Usuario del token; cada rol recibe solo lo suyo.
 * @param desde - Valor `ahora` de la consulta anterior.
 * @param ahora - Instante de la consulta.
 */
export async function consultarAvisos(
  usuario: DatosTokenAcceso,
  desde: Date | undefined,
  ahora: Date = new Date(),
): Promise<RespuestaAvisos> {
  const respuesta: RespuestaAvisos = { ahora: ahora.toISOString(), avisos: [] };
  if (!desde || desde >= ahora) {
    return respuesta;
  }
  const limite = new Date(ahora.getTime() - VENTANA_MAXIMA_MS);
  const ventana: Ventana = { gt: desde > limite ? desde : limite, lte: ahora };

  if (usuario.rol === Rol.DUENO) {
    respuesta.avisos = await avisosDelDueno(usuario.empresaId, ventana);
  } else if (usuario.rol === Rol.SUPERVISOR) {
    respuesta.avisos = await avisosDelSupervisor(usuario, ventana);
  } else {
    respuesta.avisos = await avisosDelTrabajador(usuario, ventana);
  }
  return respuesta;
}

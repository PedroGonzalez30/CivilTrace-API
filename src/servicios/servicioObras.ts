/**
 * @archivo servicioObras.ts
 * @proyecto Civil Trace
 * @descripcion Lógica de consulta y creación de obras, siempre filtrada por empresa.
 * @autor Pedro Ivan Gonzalez Valdez
 * @fecha 16/11/2026
 * @version 1.2.0
 * @historial 25/11/2026 - Emilio Manuel Esquivel - Asignar trabajadores a una obra existente
 *   (feature 006, RF-68 Asignar trabajadores a una obra)
 *   03/12/2026 - Emilio Manuel Esquivel - Editar una obra; id del supervisor y fecha de alta en la
 *   respuesta (feature 009)
 * @requerimientos RF-44 Mostrar obras
 */

// 1. Importaciones
import { prisma } from '@/baseDatos/clientePrisma';
import { Rol } from '@/generated/prisma/enums';
import type { DatosCrearObra, DatosEditarObra } from '@/esquemas/esquemasObra';
import { enviarEnlacePortal, type ResultadoEnlace } from '@/servicios/servicioEnlacePortal';
import type { DatosTokenAcceso } from '@/tipos/fastifyJwt';
import { ErrorHttp } from '@/utilidades/errores';
import { exigirSupervisorODueno, obtenerObraDeEmpresa } from '@/utilidades/permisosObra';

// 2. Tipos e interfaces
export interface ObraRespuesta {
  id: string;
  nombre: string;
  resumen: string;
  descripcion: string;
  direccion: string;
  fechaInicio: string;
  fechaFinal: string;
  cliente: string | null;
  correoCliente: string | null;
  supervisor: string | null;
  supervisorId: string | null;
  creadaEn: string;
}

interface ObraConSupervisor {
  id: string;
  nombre: string;
  resumen: string;
  descripcion: string;
  direccion: string;
  fechaInicio: Date;
  fechaFinal: Date;
  cliente: string | null;
  correoCliente: string | null;
  supervisorId: string | null;
  creadaEn: Date;
  supervisor: { nombre: string } | null;
}

// 3. Constantes del módulo
const CODIGO_PETICION_INVALIDA = 400;
const CODIGO_NO_ENCONTRADO = 404;
const LARGO_FECHA_ISO = 10;
const LONGITUD_MAXIMA_RESUMEN = 100;

// Solo se leen estos campos: así nunca se filtra por error un dato interno.
const SELECCION_OBRA = {
  id: true,
  nombre: true,
  resumen: true,
  descripcion: true,
  direccion: true,
  fechaInicio: true,
  fechaFinal: true,
  cliente: true,
  correoCliente: true,
  supervisorId: true,
  creadaEn: true,
  supervisor: { select: { nombre: true } },
} as const;

// 4. Funciones privadas
function convertirObra(obra: ObraConSupervisor): ObraRespuesta {
  return {
    id: obra.id,
    nombre: obra.nombre,
    resumen: obra.resumen,
    descripcion: obra.descripcion,
    direccion: obra.direccion,
    fechaInicio: obra.fechaInicio.toISOString().slice(0, LARGO_FECHA_ISO),
    fechaFinal: obra.fechaFinal.toISOString().slice(0, LARGO_FECHA_ISO),
    cliente: obra.cliente,
    correoCliente: obra.correoCliente,
    supervisor: obra.supervisor?.nombre ?? null,
    supervisorId: obra.supervisorId,
    creadaEn: obra.creadaEn.toISOString(),
  };
}

function crearResumen(descripcion: string): string {
  return descripcion.length > LONGITUD_MAXIMA_RESUMEN
    ? `${descripcion.slice(0, LONGITUD_MAXIMA_RESUMEN)}…`
    : descripcion;
}

async function validarSupervisor(
  empresaId: string,
  supervisorId: string | undefined,
): Promise<string | null> {
  if (!supervisorId) {
    return null;
  }
  const supervisor = await prisma.usuario.findFirst({
    where: { id: supervisorId, empresaId, rol: Rol.SUPERVISOR },
    select: { id: true },
  });
  if (!supervisor) {
    throw new ErrorHttp(CODIGO_PETICION_INVALIDA, 'El supervisor no pertenece a tu empresa');
  }
  return supervisor.id;
}

async function validarTrabajadores(empresaId: string, ids: string[]): Promise<string[]> {
  const idsUnicos = [...new Set(ids)];
  if (idsUnicos.length === 0) {
    return [];
  }
  const encontrados = await prisma.usuario.count({
    where: { id: { in: idsUnicos }, empresaId, rol: Rol.TRABAJADOR },
  });
  if (encontrados !== idsUnicos.length) {
    throw new ErrorHttp(CODIGO_PETICION_INVALIDA, 'Un trabajador no pertenece a tu empresa');
  }
  return idsUnicos;
}

// 5. Funciones públicas
/**
 * Lista las obras de una empresa, de la más reciente a la más antigua.
 *
 * @param empresaId - Id de la empresa; debe salir del token, nunca de la petición.
 * @returns Las obras de la empresa; vacío si no tiene ninguna.
 */
export async function listarObras(empresaId: string): Promise<ObraRespuesta[]> {
  const obras = await prisma.obra.findMany({
    where: { empresaId },
    select: SELECCION_OBRA,
    orderBy: { creadaEn: 'desc' },
  });
  return obras.map(convertirObra);
}

/**
 * Crea una obra dentro de la empresa del usuario.
 *
 * @param empresaId - Id de la empresa; debe salir del token, nunca de la petición.
 * @param datos - Datos ya validados con Zod.
 * @returns La obra creada.
 * @throws ErrorHttp 400 si el supervisor indicado no existe o es ambiguo.
 */
export async function crearObra(empresaId: string, datos: DatosCrearObra): Promise<ObraRespuesta> {
  const supervisorId = await validarSupervisor(empresaId, datos.supervisorId);
  const trabajadoresIds = await validarTrabajadores(empresaId, datos.trabajadoresIds);

  const obra = await prisma.obra.create({
    data: {
      nombre: datos.nombre,
      descripcion: datos.descripcion,
      resumen: crearResumen(datos.descripcion),
      direccion: datos.direccion,
      cliente: datos.cliente,
      correoCliente: datos.correoCliente,
      // Fechas a medianoche UTC para que la columna DATE no se corra de día.
      fechaInicio: new Date(`${datos.fechaInicio}T00:00:00.000Z`),
      fechaFinal: new Date(`${datos.fechaFinal}T00:00:00.000Z`),
      empresaId,
      supervisorId,
      trabajadores: { connect: trabajadoresIds.map((id) => ({ id })) },
    },
    select: SELECCION_OBRA,
  });
  return convertirObra(obra);
}

/**
 * Edita los datos de una obra (feature 009). Solo el dueño, con las mismas reglas del alta. Si
 * cambia el correo del cliente, se rota el enlace del portal y se manda al correo nuevo (P-12).
 *
 * @param empresaId - Empresa del dueño (sale del token).
 * @param obraId - Obra de la empresa.
 * @param datos - Datos ya validados con Zod.
 * @returns La obra editada y, si cambió el correo del cliente, el resultado del envío del enlace.
 * @throws ErrorHttp 404 si la obra no es de la empresa; 400 si el supervisor no es de la empresa.
 */
export async function editarObra(
  empresaId: string,
  obraId: string,
  datos: DatosEditarObra,
): Promise<{ obra: ObraRespuesta; enlacePortal: ResultadoEnlace | null }> {
  const anterior = await prisma.obra.findFirst({
    where: { id: obraId, empresaId },
    select: { id: true, correoCliente: true },
  });
  if (!anterior) {
    throw new ErrorHttp(CODIGO_NO_ENCONTRADO, 'La obra no existe');
  }
  const supervisorId = await validarSupervisor(empresaId, datos.supervisorId);

  const obra = await prisma.obra.update({
    where: { id: obraId },
    data: {
      nombre: datos.nombre,
      descripcion: datos.descripcion,
      resumen: crearResumen(datos.descripcion),
      direccion: datos.direccion,
      cliente: datos.cliente,
      correoCliente: datos.correoCliente,
      fechaInicio: new Date(`${datos.fechaInicio}T00:00:00.000Z`),
      fechaFinal: new Date(`${datos.fechaFinal}T00:00:00.000Z`),
      supervisorId,
    },
    select: SELECCION_OBRA,
  });

  const cambioCorreo = anterior.correoCliente !== datos.correoCliente;
  const enlacePortal = cambioCorreo
    ? await enviarEnlacePortal({
        id: obra.id,
        empresaId,
        nombre: obra.nombre,
        correoCliente: datos.correoCliente,
      })
    : null;
  return { obra: convertirObra(obra), enlacePortal };
}

// Feature 006 (RF-68 Asignar trabajadores a una obra, SRS v5.0).
export interface PersonaObra {
  id: string;
  nombre: string;
  oficio: string | null;
}

export interface TrabajadoresDeObra {
  asignados: PersonaObra[];
  disponibles: PersonaObra[];
}

async function consultarTrabajadoresDeObra(
  empresaId: string,
  obraId: string,
): Promise<TrabajadoresDeObra> {
  const trabajadores = await prisma.usuario.findMany({
    where: { empresaId, rol: Rol.TRABAJADOR },
    select: {
      id: true,
      nombre: true,
      oficio: true,
      obrasAsignadas: { where: { id: obraId }, select: { id: true } },
    },
    orderBy: { nombre: 'asc' },
  });
  const convertir = ({ id, nombre, oficio }: PersonaObra): PersonaObra => ({ id, nombre, oficio });
  return {
    asignados: trabajadores.filter((t) => t.obrasAsignadas.length > 0).map(convertir),
    disponibles: trabajadores.filter((t) => t.obrasAsignadas.length === 0).map(convertir),
  };
}

/**
 * Trabajadores de la empresa asignados y disponibles para una obra (RF-68).
 *
 * @param usuario - Supervisor de la obra o dueño.
 * @param obraId - Obra de la empresa.
 * @throws ErrorHttp 404 si la obra no es de la empresa; 403 sin permiso.
 */
export async function listarTrabajadoresDeObra(
  usuario: DatosTokenAcceso,
  obraId: string,
): Promise<TrabajadoresDeObra> {
  const obra = await obtenerObraDeEmpresa(obraId, usuario.empresaId);
  exigirSupervisorODueno(obra, usuario);
  return consultarTrabajadoresDeObra(usuario.empresaId, obra.id);
}

/**
 * Asigna trabajadores de la empresa a una obra ya creada (RF-68). Los que ya estaban asignados no
 * se duplican y se informan en `yaAsignados`.
 *
 * @param usuario - Supervisor de la obra o dueño.
 * @param obraId - Obra de la empresa.
 * @param trabajadoresIds - Trabajadores a asignar.
 * @throws ErrorHttp 404, 403, o 400 si un trabajador no es de la empresa.
 */
export async function asignarTrabajadoresAObra(
  usuario: DatosTokenAcceso,
  obraId: string,
  trabajadoresIds: string[],
): Promise<TrabajadoresDeObra & { yaAsignados: string[] }> {
  const obra = await obtenerObraDeEmpresa(obraId, usuario.empresaId);
  exigirSupervisorODueno(obra, usuario);
  const ids = await validarTrabajadores(usuario.empresaId, trabajadoresIds);
  const antes = await consultarTrabajadoresDeObra(usuario.empresaId, obra.id);
  const idsAsignados = new Set(antes.asignados.map((trabajador) => trabajador.id));
  const yaAsignados = ids.filter((id) => idsAsignados.has(id));

  await prisma.obra.update({
    where: { id: obra.id },
    data: { trabajadores: { connect: ids.map((id) => ({ id })) } },
  });
  return { ...(await consultarTrabajadoresDeObra(usuario.empresaId, obra.id)), yaAsignados };
}

/**
 * @archivo retroalimentacionTerceraRevision.test.ts
 * @proyecto Civil Trace
 * @descripcion Pruebas del feature 009: editar obra (dueño), editar actividad (RF-07), obras del
 *   supervisor con fecha de alta y última evidencia, y avisos para las notificaciones locales.
 * @autor Emilio Manuel Esquivel
 * @fecha 03/12/2026
 * @version 1.0.0
 * @requerimientos RF-07 Modificar actividad, CP08 obra, CP10 actividad (SRS v5.0)
 * @historial 03/12/2026 - Emilio Manuel Esquivel - Creación (feature 009)
 */

// 1. Importaciones
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { prisma } from '@/baseDatos/clientePrisma';

import { limpiarTablas } from '../configuracion/baseDatosPrueba';
import { obtenerUltimoCorreo } from '../configuracion/dobleCorreo';
import {
  construirAppPrueba,
  crearActividad,
  crearAvance,
  crearEscenarioBase,
  crearObra,
  crearUsuario,
  iniciarSesion,
} from '../configuracion/fabricas';

// 3. Constantes del módulo
const DATOS_OBRA = {
  nombre: 'Hospital general',
  descripcion: 'Construcción del hospital general de la ciudad',
  cliente: 'Ramón',
  correoCliente: 'ramon.nuevo@ejemplo.com',
  direccion: 'Avenida Reforma 100',
  fechaInicio: '2026-01-01',
  fechaFinal: '2028-12-31',
};

// 4. Pruebas
describe('Retroalimentación de la tercera revisión (feature 009)', () => {
  let app: Awaited<ReturnType<typeof construirAppPrueba>>;
  let escenario: Awaited<ReturnType<typeof crearEscenarioBase>>;

  beforeAll(async () => {
    await limpiarTablas();
    app = await construirAppPrueba();
    escenario = await crearEscenarioBase();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Editar obra', () => {
    it('CP08-E1 el dueño edita la obra y el enlace del portal va al correo nuevo', async () => {
      const respuesta = await app.inject({
        method: 'PATCH',
        url: `/obras/${escenario.obra.id}`,
        headers: iniciarSesion(app, escenario.dueno),
        payload: { ...DATOS_OBRA, supervisorId: escenario.maria.id },
      });

      expect(respuesta.statusCode).toBe(200);
      const { obra, enlacePortal } = respuesta.json();
      expect(obra).toMatchObject({
        nombre: 'Hospital general',
        correoCliente: 'ramon.nuevo@ejemplo.com',
        supervisorId: escenario.maria.id,
      });
      expect(typeof obra.creadaEn).toBe('string');
      expect(enlacePortal).toBe('ENVIADO');
      expect(obtenerUltimoCorreo('ramon.nuevo@ejemplo.com')).toBeDefined();
    });

    it('CP08-E2 sin cambiar el correo no se reenvía el enlace', async () => {
      const respuesta = await app.inject({
        method: 'PATCH',
        url: `/obras/${escenario.obra.id}`,
        headers: iniciarSesion(app, escenario.dueno),
        payload: { ...DATOS_OBRA, nombre: 'Hospital regional', supervisorId: escenario.maria.id },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(respuesta.json().enlacePortal).toBeNull();
    });

    it('CP08-E3 el supervisor no puede editar la obra', async () => {
      const respuesta = await app.inject({
        method: 'PATCH',
        url: `/obras/${escenario.obra.id}`,
        headers: iniciarSesion(app, escenario.maria),
        payload: { ...DATOS_OBRA, supervisorId: escenario.maria.id },
      });

      expect(respuesta.statusCode).toBe(403);
    });

    it('CP08-E4 rechaza fechas al revés y obras de otra empresa', async () => {
      const fechas = await app.inject({
        method: 'PATCH',
        url: `/obras/${escenario.obra.id}`,
        headers: iniciarSesion(app, escenario.dueno),
        payload: {
          ...DATOS_OBRA,
          fechaInicio: '2027-01-01',
          fechaFinal: '2026-01-01',
          supervisorId: escenario.maria.id,
        },
      });
      expect(fechas.statusCode).toBe(400);

      const duenoAjeno = await crearUsuario({
        rol: 'DUENO',
        empresaId: escenario.otraEmpresa.id,
      });
      const ajena = await app.inject({
        method: 'PATCH',
        url: `/obras/${escenario.obra.id}`,
        headers: iniciarSesion(app, duenoAjeno),
        payload: { ...DATOS_OBRA, supervisorId: escenario.maria.id },
      });
      expect(ajena.statusCode).toBe(404);
    });
  });

  describe('Editar actividad (RF-07)', () => {
    it('CP10-E1 el supervisor edita la actividad y cambia al responsable', async () => {
      const actividad = await crearActividad({
        obraId: escenario.obra.id,
        empresaId: escenario.empresa.id,
      });
      const respuesta = await app.inject({
        method: 'PATCH',
        url: `/obras/${escenario.obra.id}/actividades/${actividad.id}`,
        headers: iniciarSesion(app, escenario.maria),
        payload: {
          nombre: 'Colocar azulejo',
          descripcion: 'Azulejo del baño',
          fechaInicio: '2026-11-01',
          fechaEntrega: '2026-11-20',
          responsableId: escenario.ana.id,
        },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(respuesta.json().actividad).toMatchObject({
        nombre: 'Colocar azulejo',
        fechaInicio: '2026-11-01',
        fechaEntrega: '2026-11-20',
        responsableId: escenario.ana.id,
      });
      const guardada = await prisma.actividad.findUniqueOrThrow({ where: { id: actividad.id } });
      expect(guardada.asignadaEn).not.toBeNull();
    });

    it('CP10-E2 el trabajador no puede editar actividades', async () => {
      const actividad = await crearActividad({
        obraId: escenario.obra.id,
        empresaId: escenario.empresa.id,
        responsableId: escenario.ana.id,
      });
      const respuesta = await app.inject({
        method: 'PATCH',
        url: `/obras/${escenario.obra.id}/actividades/${actividad.id}`,
        headers: iniciarSesion(app, escenario.ana),
        payload: { nombre: 'Otro nombre', fechaEntrega: '2026-11-20' },
      });

      expect(respuesta.statusCode).toBe(403);
    });

    it('CP10-E3 rechaza la fecha de inicio posterior a la de entrega', async () => {
      const actividad = await crearActividad({
        obraId: escenario.obra.id,
        empresaId: escenario.empresa.id,
      });
      const respuesta = await app.inject({
        method: 'PATCH',
        url: `/obras/${escenario.obra.id}/actividades/${actividad.id}`,
        headers: iniciarSesion(app, escenario.dueno),
        payload: { nombre: 'Loseta', fechaInicio: '2026-12-01', fechaEntrega: '2026-11-20' },
      });

      expect(respuesta.statusCode).toBe(400);
    });
  });

  describe('Obras del supervisor', () => {
    it('CP09-E1 trae la fecha de alta y la última evidencia de un trabajador', async () => {
      const actividad = await crearActividad({
        obraId: escenario.obra.id,
        empresaId: escenario.empresa.id,
        responsableId: escenario.ana.id,
      });
      await crearAvance({
        actividadId: actividad.id,
        empresaId: escenario.empresa.id,
        registradoPorId: escenario.ana.id,
        estado: 'PENDIENTE',
        fechaRegistro: new Date('2026-12-02T18:00:00Z'),
      });
      // La evidencia del propio supervisor no cuenta como "nueva actividad".
      await crearAvance({
        actividadId: actividad.id,
        empresaId: escenario.empresa.id,
        registradoPorId: escenario.maria.id,
        fechaRegistro: new Date('2026-12-03T18:00:00Z'),
      });
      await crearObra({
        empresaId: escenario.empresa.id,
        supervisorId: escenario.maria.id,
        nombre: 'Escuela',
      });

      const respuesta = await app.inject({
        method: 'GET',
        url: '/asistencia/mis-obras',
        headers: iniciarSesion(app, escenario.maria),
      });

      expect(respuesta.statusCode).toBe(200);
      const obras = respuesta.json().obras as {
        id: string;
        nombre: string;
        creadaEn: string;
        ultimaEvidenciaEn: string | null;
      }[];
      // La más reciente primero.
      expect(obras[0]?.nombre).toBe('Escuela');
      expect(obras[0]?.ultimaEvidenciaEn).toBeNull();
      const hospital = obras.find((obra) => obra.id === escenario.obra.id);
      expect(hospital?.ultimaEvidenciaEn).toBe('2026-12-02T18:00:00.000Z');
      expect(typeof hospital?.creadaEn).toBe('string');
    });
  });

  describe('Avisos para notificaciones', () => {
    it('CP21-N1 la primera consulta no trae avisos, solo el instante de inicio', async () => {
      const respuesta = await app.inject({
        method: 'GET',
        url: '/notificaciones',
        headers: iniciarSesion(app, escenario.maria),
      });

      expect(respuesta.statusCode).toBe(200);
      expect(respuesta.json().avisos).toEqual([]);
      expect(typeof respuesta.json().ahora).toBe('string');
    });

    it('CP21-N2 el supervisor recibe la evidencia nueva de un trabajador', async () => {
      const desde = new Date(Date.now() - 60_000).toISOString();
      const actividad = await crearActividad({
        obraId: escenario.obra.id,
        empresaId: escenario.empresa.id,
        responsableId: escenario.ana.id,
        nombre: 'Pintar fachada',
      });
      await crearAvance({
        actividadId: actividad.id,
        empresaId: escenario.empresa.id,
        registradoPorId: escenario.ana.id,
        estado: 'PENDIENTE',
        fechaRegistro: new Date(),
      });

      const respuesta = await app.inject({
        method: 'GET',
        url: `/notificaciones?desde=${encodeURIComponent(desde)}`,
        headers: iniciarSesion(app, escenario.maria),
      });

      const avisos = respuesta.json().avisos as { tipo: string; mensaje: string }[];
      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({ tipo: 'EVIDENCIA_NUEVA' });
      expect(avisos[0]?.mensaje).toContain('Pintar fachada');
    });

    it('CP21-N3 el trabajador recibe la actividad asignada y la revisión de su evidencia', async () => {
      const desde = new Date(Date.now() - 60_000).toISOString();
      const creada = await app.inject({
        method: 'POST',
        url: `/obras/${escenario.obra.id}/actividades`,
        headers: iniciarSesion(app, escenario.maria),
        payload: {
          nombre: 'Resanar muro',
          fechaEntrega: '2026-12-20',
          responsableId: escenario.ana.id,
        },
      });
      expect(creada.statusCode).toBe(201);
      const idActividad = creada.json().actividad.id as string;
      const avance = await crearAvance({
        actividadId: idActividad,
        empresaId: escenario.empresa.id,
        registradoPorId: escenario.ana.id,
        estado: 'PENDIENTE',
        fechaRegistro: new Date(),
      });
      const revision = await app.inject({
        method: 'PATCH',
        url: `/obras/${escenario.obra.id}/actividades/${idActividad}/avances/${avance.id}/revision`,
        headers: iniciarSesion(app, escenario.maria),
        payload: { decision: 'APROBAR' },
      });
      expect(revision.statusCode).toBe(200);

      const respuesta = await app.inject({
        method: 'GET',
        url: `/notificaciones?desde=${encodeURIComponent(desde)}`,
        headers: iniciarSesion(app, escenario.ana),
      });

      const tipos = (respuesta.json().avisos as { tipo: string }[]).map((aviso) => aviso.tipo);
      expect(tipos).toEqual(expect.arrayContaining(['ACTIVIDAD_ASIGNADA', 'EVIDENCIA_APROBADA']));
    });

    it('CP21-N4 el dueño recibe la respuesta del cliente a una entrega', async () => {
      const desde = new Date(Date.now() - 60_000).toISOString();
      await prisma.entrega.create({
        data: {
          obraId: escenario.obra.id,
          empresaId: escenario.empresa.id,
          fechaInicio: new Date('2026-11-01T00:00:00Z'),
          fechaFin: new Date('2026-11-30T00:00:00Z'),
          estado: 'CON_OBSERVACIONES',
          nombreCliente: 'Ramón',
          observaciones: 'Falta pintar',
          respondidaEn: new Date(),
        },
      });

      const respuesta = await app.inject({
        method: 'GET',
        url: `/notificaciones?desde=${encodeURIComponent(desde)}`,
        headers: iniciarSesion(app, escenario.dueno),
      });

      const avisos = respuesta.json().avisos as { tipo: string; mensaje: string }[];
      expect(avisos).toHaveLength(1);
      expect(avisos[0]?.tipo).toBe('ENTREGA_CON_OBSERVACIONES');
      expect(avisos[0]?.mensaje).toContain('Ramón');

      // Otra empresa no ve los avisos de esta.
      const duenoAjeno = await crearUsuario({ rol: 'DUENO', empresaId: escenario.otraEmpresa.id });
      const ajena = await app.inject({
        method: 'GET',
        url: `/notificaciones?desde=${encodeURIComponent(desde)}`,
        headers: iniciarSesion(app, duenoAjeno),
      });
      expect(ajena.json().avisos).toEqual([]);
    });

    it('CP21-N5 rechaza una fecha inválida', async () => {
      const respuesta = await app.inject({
        method: 'GET',
        url: '/notificaciones?desde=ayer',
        headers: iniciarSesion(app, escenario.maria),
      });

      expect(respuesta.statusCode).toBe(400);
    });
  });
});

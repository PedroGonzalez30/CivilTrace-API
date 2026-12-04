/**
 * @archivo recuperarContrasena.test.ts
 * @proyecto Civil Trace
 * @descripcion Pruebas del feature 010 (D-42): pedir un código por correo y restablecer la
 *   contraseña olvidada.
 * @autor Emilio Manuel Esquivel
 * @fecha 04/12/2026
 * @version 1.0.0
 * @requerimientos RF-03 Iniciar sesión (recuperación de acceso)
 * @historial 04/12/2026 - Emilio Manuel Esquivel - Creación (feature 010)
 */

// 1. Importaciones
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { prisma } from '@/baseDatos/clientePrisma';

import { limpiarTablas } from '../configuracion/baseDatosPrueba';
import {
  correosEnviados,
  extraerCodigo,
  obtenerUltimoCorreo,
  restaurarCorreo,
  simularFalloCorreo,
} from '../configuracion/dobleCorreo';
import { construirAppPrueba, crearEmpresa, crearUsuario } from '../configuracion/fabricas';

// 3. Constantes del módulo
const CORREO = 'olvido@ejemplo.com';
const CONTRASENA_NUEVA = 'NuevaSegura1';
// Cada petición sale de otra IP: el límite por IP (5 en 15 min) se prueba aparte.
let ultimaIp = 0;
const otraIp = () => `10.0.${Math.floor(++ultimaIp / 250)}.${ultimaIp % 250}`;

// 4. Pruebas
describe('Recuperar contraseña (feature 010, D-42)', () => {
  let app: Awaited<ReturnType<typeof construirAppPrueba>>;
  let usuarioId: string;

  beforeAll(async () => {
    await limpiarTablas();
    app = await construirAppPrueba();
    const empresa = await crearEmpresa();
    const usuario = await crearUsuario({
      rol: 'TRABAJADOR',
      empresaId: empresa.id,
      correo: CORREO,
    });
    usuarioId = usuario.id;
  });

  beforeEach(async () => {
    restaurarCorreo();
    await prisma.codigoRecuperacion.deleteMany();
  });

  afterAll(async () => {
    restaurarCorreo();
    await app.close();
  });

  const pedirCodigo = (correo = CORREO) =>
    app.inject({
      method: 'POST',
      url: '/auth/recuperar-contrasena',
      payload: { correo },
      remoteAddress: otraIp(),
    });

  const restablecer = (codigo: string, contrasenaNueva = CONTRASENA_NUEVA) =>
    app.inject({
      method: 'POST',
      url: '/auth/restablecer-contrasena',
      payload: { correo: CORREO, codigo, contrasenaNueva },
      remoteAddress: otraIp(),
    });

  it('CP03-R1 manda el código al correo y con él se pone la contraseña nueva', async () => {
    const sesion = await prisma.tokenRefresco.create({
      data: {
        tokenHash: `hash-${Date.now()}`,
        familiaId: 'familia-previa',
        usuarioId,
        venceEn: new Date(Date.now() + 60_000),
      },
    });

    const pedido = await pedirCodigo(' Olvido@Ejemplo.com ');
    expect(pedido.statusCode).toBe(202);
    const codigo = extraerCodigo(obtenerUltimoCorreo(CORREO));
    expect(codigo).toMatch(/^\d{6}$/);

    const respuesta = await restablecer(codigo ?? '');
    expect(respuesta.statusCode).toBe(204);

    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { correo: CORREO, contrasena: CONTRASENA_NUEVA },
    });
    expect(login.statusCode).toBe(200);
    // Las sesiones abiertas antes del cambio quedan cerradas.
    const previa = await prisma.tokenRefresco.findUnique({ where: { id: sesion.id } });
    expect(previa?.revocadoEn).not.toBeNull();
    // El código ya no sirve una segunda vez.
    expect((await restablecer(codigo ?? '', 'OtraSegura2')).json().motivo).toBe('CODIGO_VENCIDO');
  });

  it('CP03-R2 responde igual si el correo no tiene cuenta y no manda nada', async () => {
    const respuesta = await pedirCodigo('nadie@ejemplo.com');

    expect(respuesta.statusCode).toBe(202);
    expect(respuesta.json().mensaje).toBe((await pedirCodigo()).json().mensaje);
    expect(obtenerUltimoCorreo('nadie@ejemplo.com')).toBeUndefined();
  });

  it('CP03-R3 no manda otro código antes de un minuto', async () => {
    await pedirCodigo();
    await pedirCodigo();

    expect(correosEnviados.filter((correo) => correo.para === CORREO)).toHaveLength(1);
  });

  it('CP03-R4 cuenta los intentos fallidos y al quinto invalida el código', async () => {
    await pedirCodigo();
    const codigo = extraerCodigo(obtenerUltimoCorreo(CORREO)) ?? '';
    const incorrecto = codigo === '000000' ? '111111' : '000000';

    const primero = await restablecer(incorrecto);
    expect(primero.statusCode).toBe(400);
    expect(primero.json()).toMatchObject({
      motivo: 'CODIGO_INCORRECTO',
      mensaje: 'Código incorrecto. Te quedan 4 intentos',
    });
    for (let intento = 2; intento <= 5; intento += 1) {
      await restablecer(incorrecto);
    }

    expect((await restablecer(codigo)).json().motivo).toBe('CODIGO_VENCIDO');
  });

  it('CP03-R5 rechaza un código vencido', async () => {
    await pedirCodigo();
    const codigo = extraerCodigo(obtenerUltimoCorreo(CORREO)) ?? '';
    await prisma.codigoRecuperacion.updateMany({ data: { venceEn: new Date(Date.now() - 1000) } });

    const respuesta = await restablecer(codigo);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.json().motivo).toBe('CODIGO_VENCIDO');
  });

  it('CP03-R6 exige las reglas de contraseña y un código de 6 dígitos', async () => {
    expect((await restablecer('123456', 'debil')).statusCode).toBe(400);
    expect((await restablecer('12ab56')).statusCode).toBe(400);
  });

  it('CP03-R7 un correo sin cuenta no puede restablecer', async () => {
    const respuesta = await app.inject({
      method: 'POST',
      url: '/auth/restablecer-contrasena',
      payload: { correo: 'nadie@ejemplo.com', codigo: '123456', contrasenaNueva: CONTRASENA_NUEVA },
    });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.json().motivo).toBe('CODIGO_VENCIDO');
  });

  it('CP03-R8 avisa si el correo no se pudo enviar', async () => {
    simularFalloCorreo();

    expect((await pedirCodigo()).statusCode).toBe(502);
  });

  it('CP03-R9 limita las solicitudes de código por IP', async () => {
    const pedirDesdeLaMismaIp = () =>
      app.inject({
        method: 'POST',
        url: '/auth/recuperar-contrasena',
        payload: { correo: 'nadie@ejemplo.com' },
        remoteAddress: '192.0.2.1',
      });
    for (let intento = 1; intento <= 5; intento += 1) {
      expect((await pedirDesdeLaMismaIp()).statusCode).toBe(202);
    }

    expect((await pedirDesdeLaMismaIp()).statusCode).toBe(429);
  });
});

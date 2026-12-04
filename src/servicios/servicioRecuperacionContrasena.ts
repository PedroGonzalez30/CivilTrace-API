/**
 * @archivo servicioRecuperacionContrasena.ts
 * @proyecto Civil Trace
 * @descripcion Recuperar la contraseña olvidada (D-42): se manda un código de 6 dígitos al correo
 *   de la cuenta y con él se pone una contraseña nueva. El código se guarda como HMAC, vence en
 *   15 minutos y admite 5 intentos; al restablecer se cierran todas las sesiones.
 * @autor Emilio Manuel Esquivel
 * @fecha 04/12/2026
 * @version 1.0.0
 * @requerimientos RF-03 Iniciar sesión (recuperación de acceso)
 * @historial 04/12/2026 - Emilio Manuel Esquivel - Creación (feature 010)
 */

// 1. Importaciones
import { randomInt, timingSafeEqual } from 'node:crypto';

import * as argon2 from 'argon2';

import { prisma } from '@/baseDatos/clientePrisma';
import { entorno } from '@/configuracion/entorno';
import {
  MAXIMO_INTENTOS_CODIGO_RECUPERACION,
  MINUTOS_VIGENCIA_CODIGO_RECUPERACION,
  SEGUNDOS_ENTRE_CODIGOS_RECUPERACION,
} from '@/constantes/autenticacion';
import { DIGITOS_CODIGO } from '@/constantes/portal';
import type { DatosRestablecerContrasena } from '@/esquemas/esquemasAutenticacion';
import { enviarCorreo } from '@/servicios/servicioCorreo';
import { calcularHmacCodigo } from '@/utilidades/cifrado';
import { ErrorHttp } from '@/utilidades/errores';

// 3. Constantes del módulo
const CODIGO_PETICION_INVALIDA = 400;
const MILISEGUNDOS_POR_MINUTO = 60_000;
const MILISEGUNDOS_POR_SEGUNDO = 1000;
// Mismo mensaje si el correo no existe o el código venció: no revela qué correos hay.
const MENSAJE_CODIGO_VENCIDO = 'El código no es válido o ya venció. Pide uno nuevo';

// 4. Funciones privadas
function generarCodigo(): string {
  return String(randomInt(0, 10 ** DIGITOS_CODIGO)).padStart(DIGITOS_CODIGO, '0');
}

function sonIguales(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB);
}

function errorCodigoVencido(): ErrorHttp {
  return new ErrorHttp(
    CODIGO_PETICION_INVALIDA,
    MENSAJE_CODIGO_VENCIDO,
    undefined,
    'CODIGO_VENCIDO',
  );
}

// 5. Funciones públicas
/**
 * Manda un código nuevo al correo si pertenece a una cuenta. Si el correo no existe, o si ya se
 * mandó uno hace menos de un minuto, no hace nada: la respuesta es la misma en todos los casos.
 *
 * @param correo - Correo ya normalizado.
 * @throws ErrorHttp 502/503 si el correo no se pudo enviar.
 */
export async function solicitarRecuperacion(correo: string): Promise<void> {
  const usuario = await prisma.usuario.findUnique({
    where: { correo },
    select: { id: true, nombre: true },
  });
  if (!usuario) {
    return;
  }

  const ultimo = await prisma.codigoRecuperacion.findFirst({
    where: { usuarioId: usuario.id },
    orderBy: { creadoEn: 'desc' },
    select: { creadoEn: true },
  });
  const limite = Date.now() - SEGUNDOS_ENTRE_CODIGOS_RECUPERACION * MILISEGUNDOS_POR_SEGUNDO;
  if (ultimo && ultimo.creadoEn.getTime() > limite) {
    return;
  }

  const codigo = generarCodigo();
  const venceEn = new Date(
    Date.now() + MINUTOS_VIGENCIA_CODIGO_RECUPERACION * MILISEGUNDOS_POR_MINUTO,
  );
  await prisma.$transaction([
    prisma.codigoRecuperacion.updateMany({
      where: { usuarioId: usuario.id, invalidado: false, usadoEn: null },
      data: { invalidado: true },
    }),
    prisma.codigoRecuperacion.create({
      data: {
        usuarioId: usuario.id,
        codigoHash: calcularHmacCodigo(codigo, entorno.JWT_SECRETO),
        venceEn,
      },
    }),
  ]);

  const texto = [
    `Hola, ${usuario.nombre}.`,
    `Tu código para restablecer tu contraseña de Civil Trace es: ${codigo}`,
    `Vence en ${MINUTOS_VIGENCIA_CODIGO_RECUPERACION} minutos.`,
    'Si tú no lo pediste, ignora este correo: tu contraseña no cambia.',
  ].join('\n');
  await enviarCorreo({
    para: correo,
    asunto: `Tu código de Civil Trace: ${codigo}`,
    texto,
    html: texto
      .split('\n')
      .map((linea) => `<p>${linea.replace(codigo, `<strong>${codigo}</strong>`)}</p>`)
      .join(''),
  });
}

/**
 * Pone la contraseña nueva si el código es el vigente de esa cuenta. Cada intento fallido cuenta;
 * al quinto el código se invalida. Al restablecer se cierran todas las sesiones de la cuenta.
 *
 * @param datos - Correo, código y contraseña nueva (ya validada).
 * @throws ErrorHttp 400 `CODIGO_VENCIDO` si no hay código vigente (o el correo no existe);
 *   `CODIGO_INCORRECTO` si no coincide, con los intentos restantes en el mensaje.
 */
export async function restablecerContrasena(datos: DatosRestablecerContrasena): Promise<void> {
  const usuario = await prisma.usuario.findUnique({
    where: { correo: datos.correo },
    select: { id: true },
  });
  if (!usuario) {
    throw errorCodigoVencido();
  }

  const vigente = await prisma.codigoRecuperacion.findFirst({
    where: { usuarioId: usuario.id, invalidado: false, usadoEn: null, venceEn: { gt: new Date() } },
    orderBy: { creadoEn: 'desc' },
  });
  if (!vigente) {
    throw errorCodigoVencido();
  }

  if (!sonIguales(vigente.codigoHash, calcularHmacCodigo(datos.codigo, entorno.JWT_SECRETO))) {
    const { intentos } = await prisma.codigoRecuperacion.update({
      where: { id: vigente.id },
      data: { intentos: { increment: 1 } },
      select: { intentos: true },
    });
    const restantes = MAXIMO_INTENTOS_CODIGO_RECUPERACION - intentos;
    if (restantes <= 0) {
      await prisma.codigoRecuperacion.update({
        where: { id: vigente.id },
        data: { invalidado: true },
      });
    }
    throw new ErrorHttp(
      CODIGO_PETICION_INVALIDA,
      restantes > 0
        ? `Código incorrecto. Te quedan ${restantes} intentos`
        : 'Código incorrecto. Pide un código nuevo',
      undefined,
      'CODIGO_INCORRECTO',
    );
  }

  const contrasenaHash = await argon2.hash(datos.contrasenaNueva);
  const ahora = new Date();
  await prisma.$transaction([
    prisma.usuario.update({ where: { id: usuario.id }, data: { contrasenaHash } }),
    prisma.codigoRecuperacion.update({ where: { id: vigente.id }, data: { usadoEn: ahora } }),
    prisma.tokenRefresco.updateMany({
      where: { usuarioId: usuario.id, revocadoEn: null },
      data: { revocadoEn: ahora },
    }),
  ]);
}

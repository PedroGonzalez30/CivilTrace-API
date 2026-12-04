# Feature 010: recuperar la contraseña olvidada

**Rama**: `010-recuperar-contrasena` (API y app; salen de `009-retroalimentacion-tercera-revision`,
que aún no se une) · **Fecha**: 04/12/2026 · **Autor**: Emilio Manuel Esquivel · **Origen**: al
preparar la entrega al cliente se vio que "¿Olvidaste tu contraseña?" no hacía nada. Decisión D-42.

## Flujo

1. En el inicio de sesión, "¿Olvidaste tu contraseña?" abre **Recuperar contraseña**.
2. La persona escribe su correo y toca **Enviar código**. La API manda un código de 6 dígitos al
   correo si tiene cuenta; la respuesta es la misma si no la tiene.
3. Escribe el código, la contraseña nueva y su confirmación, y toca **Cambiar contraseña**.
4. La API cambia la contraseña y cierra todas las sesiones abiertas. La app avisa y regresa al inicio
   de sesión. **Reenviar código** se activa a los 60 s; **Usar otro correo** vuelve al paso 2.

## Contratos nuevos

- `POST /auth/recuperar-contrasena` `{ correo }` → 202 `{ mensaje }` siempre, salvo 502/503 si el
  correo no se pudo enviar y 429 tras 5 solicitudes por IP en 15 minutos. A lo más un código por
  minuto por cuenta (los demás se ignoran en silencio).
- `POST /auth/restablecer-contrasena` `{ correo, codigo, contrasenaNueva }` → 204. 400 con
  `motivo: CODIGO_VENCIDO` (sin código vigente o correo sin cuenta) o `CODIGO_INCORRECTO` (con los
  intentos restantes en `mensaje`; al quinto el código se invalida). La contraseña sigue D-12.

## Datos

Tabla `CodigoRecuperacion` (migración `20261204232112_codigo_recuperacion`, solo crea la tabla):
`usuarioId`, `codigoHash` (HMAC con `JWT_SECRETO`), `venceEn` (15 min), `intentos`, `usadoEn`,
`invalidado`. Al pedir un código nuevo se invalidan los anteriores de la cuenta.

## Pruebas

- API `pruebas/integracion/recuperarContrasena.test.ts`: CP03-R1 a CP03-R9 (flujo completo y cierre
  de sesiones, correo sin cuenta, un código por minuto, 5 intentos, vencido, reglas, fallo de correo
  y límite por IP).
- App `__tests__/recuperarContrasena-test.tsx`: CP03-R1-APP a CP03-R4-APP.

## Despliegue

Nada nuevo en Azure: usa el correo de Communication Services del feature 004 y la migración se
aplica sola al arrancar (T-21).

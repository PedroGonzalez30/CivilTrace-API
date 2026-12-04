# Feature 009: retroalimentación de la tercera revisión del equipo

**Rama**: `009-retroalimentacion-tercera-revision` (API sale de `main`; app sale de
`008-arreglo-apk` para que el APK lleve su arreglo) · **Fecha**: 03/12/2026 · **Autor**: Emilio
Manuel Esquivel · **Origen**: lista de cambios del equipo (03/12/2026) y dos comentarios de Manuel.
Emilio decidió el 03/12/2026: notificaciones locales con consulta (no push), el trabajador recibe
aviso de actividad asignada y de evidencia revisada, y editar obra y actividad "como al crear".

| #   | Comentario del equipo                                                                                         | Cambio                                                                                                                                                                                                                                                 | Decisión    |
| --- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| 1   | "Agregar * a las obligatorias"                                                                                | `EtiquetaCampo`: asterisco rojo en `CampoTexto`, `SelectorOpcion` y `SelectorRol` (`esObligatorio`). Se marca en inicio de sesión, registro, empresa, perfil, contraseña, nueva/editar obra y nueva/editar actividad.                                  | D-41        |
| 2   | "En supervisor las obras nuevas primero"; Manuel: "opción para acomodarlas por días restantes o por creación" | `/asistencia/mis-obras` devuelve `creadaEn`; la lista del supervisor ordena por **Más recientes** (por defecto) o **Días restantes** (fecha de fin más cercana primero).                                                                               | D-41        |
| 3   | "Algunos difuminados están descuadrados"                                                                      | Los avisos con fondo difuminado empezaban a 96 px fijos, pero el encabezado real mide 56–76 px más el área segura: quedaba una franja sin difuminar. Ahora usan la altura medida del encabezado; menú y "eliminar" cubren también la barra de Android. | D-41        |
| 4   | "Poder editar actividades"                                                                                    | `PATCH /obras/:id/actividades/:id` (dueño o supervisor de la obra; mismos datos del alta; bloqueada si el cliente ya la aceptó, D-31). Botón "Editar actividad" en el detalle.                                                                         | D-40, RF-07 |
| 5   | "Editar obras"                                                                                                | `PATCH /obras/:id` (solo dueño; mismos datos del alta sin trabajadores, que se agregan con RF-68). Si cambia el correo del cliente se rota el enlace y se manda al correo nuevo (P-12). Botón "Editar obra" en el detalle.                             | D-40        |
| 6   | "Los campos de texto de ejemplo en gris claro"                                                                | `COLORES.marcador` `#6b7280` → `#a3acb9` y el texto escrito pasa al color del texto (antes ambos eran grises y se confundían).                                                                                                                         | D-41        |
| 7   | Notificación al dueño cuando el cliente acepta o rechaza                                                      | Aviso `ENTREGA_ACEPTADA` / `ENTREGA_CON_OBSERVACIONES`.                                                                                                                                                                                                | D-39        |
| 8   | Notificación al supervisor cuando un trabajador sube una actividad                                            | Aviso `EVIDENCIA_NUEVA` (evidencias de trabajadores en sus obras).                                                                                                                                                                                     | D-39        |
| 9   | "Nueva actividad" arriba a la derecha en la tarjeta de la obra (supervisor)                                   | `/asistencia/mis-obras` devuelve `ultimaEvidenciaEn`; la app guarda en el teléfono la última que el supervisor vio por obra y muestra la insignia hasta que abre la obra.                                                                              | D-39        |
| 10  | "Al trabajador le llegará una notificación de una actividad subida"                                           | Avisos `ACTIVIDAD_ASIGNADA` (al crearla o cambiar de responsable; `Actividad.asignadaEn`) y `EVIDENCIA_APROBADA` / `EVIDENCIA_RECHAZADA`.                                                                                                              | D-39        |
| M   | Manuel: "en métricas, 'Sin datos' se sale de la pantalla"                                                     | `TarjetaMetrica`: el título se encoge y parte en renglones; un valor sin número usa letra más chica.                                                                                                                                                   | D-41        |

## Contratos nuevos

- `PATCH /obras/:idObra` (dueño): cuerpo igual a `POST /obras` sin `trabajadoresIds`. Respuesta
  `{ obra, enlacePortal }`; `enlacePortal` es `null` si no cambió el correo del cliente.
- `PATCH /obras/:idObra/actividades/:idActividad` (dueño o supervisor de la obra): cuerpo igual a
  `POST /obras/:idObra/actividades`. Respuesta `{ actividad }`. 409 si el cliente ya la aceptó.
- `GET /notificaciones?desde=<ISO>` (cualquier rol): `{ ahora, avisos: [{ id, tipo, titulo,
mensaje, obraId, actividadId, fecha }] }`. Sin `desde` no devuelve avisos (primera consulta del
  teléfono). Ventana máxima de 7 días y 20 avisos por tipo.
- `GET /obras` y `PATCH /obras/:id` agregan `supervisorId` y `creadaEn`; `GET /asistencia/mis-obras`
  agrega `creadaEn` y `ultimaEvidenciaEn`, y ordena por fecha de alta (la más reciente primero).

**Migración**: `20261204061434_actividad_asignada_en` (agrega una columna nula). En Azure la aplica
sola `npm start` (T-21).

**Dependencia nueva (app)**: `expo-notifications` (~58.1). Las notificaciones locales funcionan en
Expo Go; no hace falta Firebase.

**Pruebas**: API `pruebas/integracion/retroalimentacionTerceraRevision.test.ts`; app
`__tests__/retroalimentacionTerceraRevision-test.tsx` y `actividadesEvidencias-test.tsx`.

**Fuera de alcance**: notificaciones con la app cerrada (requieren push con Firebase); tocar una
notificación abre la app, pero todavía no navega a la obra o actividad.

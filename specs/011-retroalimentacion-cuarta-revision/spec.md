# Feature 011: retroalimentación de la cuarta revisión

**Rama**: `011-retroalimentacion-cuarta-revision` (API sale de `main`, app de `master`) ·
**Fecha**: 10/12/2026 · **Autor**: Emilio Manuel Esquivel · **Origen**: comentarios del equipo sobre
el último APK. Decisión D-43.

## Cambios

1. **Mi asistencia (trabajador)**: `GET /asistencia/mi-dia` omite las obras cuya `fechaFinal` ya
   pasó, salvo las que tengan un registro de hoy, y ordena por `creadaEn` de la más reciente a la
   más antigua. La respuesta no cambia de forma. En la app, el QR va antes de las tarjetas y el
   mensaje sin obras es "No tienes obras vigentes asignadas.".
2. **Subir evidencia**: "Cambiar foto" va debajo de la ubicación para no salirse de la tarjeta, y
   pregunta si la foto se toma con la cámara o se elige de la galería.

## Pruebas

- API `pruebas/integracion/resumenDia.test.ts`: CP21-A35.
- App: CP21-A35-APP (`PantallaMiAsistencia-test.tsx`) y CP12-A20-APP
  (`ubicacionEvidencias-test.tsx`).
- Manual: en un teléfono, "Cambiar foto" queda dentro de la tarjeta con coordenadas y precisión.

## Despliegue

Sin migraciones. El filtro y el orden funcionan al desplegar la API; lo demás requiere un APK nuevo.

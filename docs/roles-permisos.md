# Roles y permisos

La matriz vive en [`packages/shared/src/permisos.ts`](../packages/shared/src/permisos.ts).
El backend la aplica en **cada ruta** (`can(modulo, accion)`); la web sólo la usa para ocultar
opciones. Ocultar un botón nunca es la protección.

Acciones: **V** ver · **C** crear · **E** editar · **D** eliminar/anular.

| Módulo | Administrador | Encargado | Trabajador | Consulta |
| --- | --- | --- | --- | --- |
| Panel principal | V | V | V | V |
| Usuarios | VCED | — | — | — |
| Bitácora | V | — | — | — |
| Productores | VCED | V | V | V |
| Cultivos | VCED | V | V | V |
| Cosechas | VCED | VCE | VC | V |
| Bodegas | VCED | VCE | V | V |
| Lotes | VCED | VCE | V | V |
| Inventario | VCED | VCE | V | V |
| Calidad | VCED | VCE | V | V |
| Mermas | VCED | VC | — | V |
| Jornaleros | VCED | V | V | V |
| Jornadas | VCED | VCE | VC | V |
| Pagos | VCED | V | — | V |
| Reportes | VCED | V | — | V |

Reglas adicionales:

- Registrar una cosecha **con lotes** exige además `lotes:crear`.
- Los **ajustes** de inventario requieren `inventario:eliminar` (sólo administrador); salidas y transferencias, `inventario:crear`.
- **Actividades y tarifas** se consultan con `jornadas:ver`; crearlas o cambiarlas exige `pagos:editar` (sólo administrador), porque determinan los importes.
- **Pagos:** registrar exige `pagos:crear` y anular `pagos:editar` (sólo administrador). El trabajador puede ver la lista de jornaleros para registrar jornadas.
- Un administrador no puede desactivarse ni quitarse el rol a sí mismo.
- Desactivar un usuario, cambiar su rol o su contraseña cierra todas sus sesiones al instante.
- Cada petición autenticada verifica en la base de datos que la cuenta siga activa.

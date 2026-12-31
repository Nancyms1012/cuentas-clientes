# Cuentas de Clientes

Web app instalable (se agrega a la pantalla de inicio del celular) para personas que venden cosas a pagos.
Cada vendedora entra con su correo y contraseña, y solo con un **código de invitación** de un solo uso que genera la administradora.

- **Carpetas por cliente**, y dentro de cada una las cuentas (artículo con foto, frecuencia semanal/quincenal/mensual, monto total, monto de cada pago, abonos con su fecha, saldo y calendario de pagos).
- **Pantalla Hoy**: lo atrasado, lo de hoy y el total que corresponde cobrar.
- **Comprobante por WhatsApp** al registrar un abono (texto listo en WhatsApp, o imagen para compartir) y estado de cuenta.
- **Foto del artículo**: la toma o sube la vendedora, o se sugiere una de Pixabay o Pexels al escribir el nombre (opcional, necesita `PIXABAY_API_KEY` o `PEXELS_API_KEY`).
- **Correo diario** con el total que corresponde cobrar (opcional, necesita `RESEND_API_KEY`).
- Respaldo en JSON (clientes, cuentas, abonos y fotos), modo claro/oscuro/automático.

Arquitectura igual a Agenda de Citas: Cloudflare Worker con assets + Workers KV. Contexto completo en `HANDOFF.md`.

## Estructura

| Ruta | Qué es |
|---|---|
| `worker.js` | enruta `/api/*` y el cron |
| `functions/api/[[path]].js` | toda la API (cuentas, datos, fotos, administración, correos) |
| `public/logica.js` | cálculo de cuotas, atrasos, cobros y mensajes de WhatsApp (lo usan la pantalla y el Worker) |
| `public/index.html`, `app.js`, `styles.css` | la app |
| `public/admin.html`, `admin.js` | administración (códigos, cuentas) con `CLAVE_EDICION` |
| `pruebas/` | pruebas (ver abajo) |

## Pruebas

```
pruebas/preparar.sh                      # copia local de la API para Node (pruebas/api.mjs, ignorada por git)
bash -lc 'node pruebas/logica.mjs'       # cuotas, fechas, atrasos, textos
bash -lc 'node pruebas/cuentas.mjs'      # API: invitaciones, entrada, datos, fotos, Pexels (simulado), correos, borrado
bash -lc 'node pruebas/kv-real.mjs'      # KV con los límites reales (1 escritura/s por clave, listas atrasadas)
bash -lc 'node pruebas/app-dom.mjs'      # la app completa con jsdom
bash -lc 'node pruebas/fotos-dom.mjs'    # fotos y sugerencias
bash -lc 'node pruebas/admin-dom.mjs'    # administración
```
jsdom no está en el repo: en una carpeta temporal `npm install jsdom@24` y enlace `pruebas/node_modules` hacia ella.

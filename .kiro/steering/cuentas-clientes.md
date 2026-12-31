# Cuentas de Clientes (Nancy / Nancyms1012)

Repo `Nancyms1012/cuentas-clientes`, rama `main`. **Leer primero `HANDOFF.md`**, luego README.md.

- Web app instalable (Cloudflare Worker con assets + Workers KV `CUENTAS_KV`), calcada de Agenda de Citas pero sin páginas públicas: varias vendedoras, código de invitación de un solo uso (admin en `/admin.html` con `CLAVE_EDICION`), carpetas por cliente, cuentas a pagos (semanal/quincenal/mensual), abonos, saldo, calendario, comprobante por WhatsApp (`wa.me`, texto o imagen), foto del artículo (Pixabay o Pexels opcional), correo diario de cobros (Resend opcional).
- El saldo y el calendario se calculan en `public/logica.js` (lo usan la app y el Worker). No guardar saldos.
- UI en español con voseo; moneda ₡; sin colores propios (grises). Subir `?v=N` de css/js en `index.html` y `admin.html` en cada cambio.
- Antes de subir: `pruebas/preparar.sh` y correr `logica`, `cuentas`, `kv-real`, `app-dom`, `fotos-dom`, `admin-dom` (con `bash -lc 'node ...'`; jsdom vía enlace `pruebas/node_modules`).
- Sandbox: el token no crea repos (403); Playwright se colgó (usar jsdom); en el código de Playwright no existen `URL` ni `require`.
- Al reportar fallos en producción pedir el mensaje exacto del error en pantalla.

# HANDOFF · Cuentas de Clientes

Leer primero. Repo `Nancyms1012/cuentas-clientes` (rama `main`; push directo = deploy cuando esté conectado a Cloudflare).

## Qué es
App para vendedoras que venden a pagos (idea de Nancy, dic 2026). Mismo modelo que Agenda de Citas: varias cuentas, código de invitación de un solo uso que genera Nancy en `/admin.html`. UI en español (voseo). Nancy no puede instalar software: todo por GitHub web y el panel de Cloudflare.

## Estado (31 dic 2026)
Construida y probada en el sandbox con KV simulado y jsdom. **KV creado (ID en wrangler.toml); falta conectar el Worker y los secretos.** Nunca se vio en un celular ni en un navegador real (el Playwright del sandbox se colgó): hay que revisar el aspecto en un iPhone/Android real.

## Pasos de Nancy para publicarla
1. Cloudflare > Storage & Databases > KV > **Create** un namespace llamado `CUENTAS_KV`. Copiar su **ID** y pegarlo en `wrangler.toml` (línea `id = "PEGAR_AQUI_EL_ID_DEL_KV"`). No reutilizar `AGENDA_KV`.
2. Workers & Pages > Create > importar el repo `cuentas-clientes` (es un Worker con assets, como Agenda de Citas; sin comando de build).
3. Settings > Variables and Secrets: `CLAVE_EDICION` (tipo Secret, la clave de administradora). Opcionales: `RESEND_API_KEY` (la misma de Agenda de Citas sirve; remitente `noreply@raceclubhub.com`), `PIXABAY_API_KEY` (gratis en pixabay.com/api/docs) o `PEXELS_API_KEY` (hoy Pexels no entrega llaves nuevas).
4. Opcional: dominio propio (por ejemplo `cuentas.raceclubhub.com`).
5. Entrar a `/admin.html`, crear un código y registrar la primera cuenta.

## Datos en KV (binding `CUENTAS_KV`)
- Globales: `user:<uid>`, `email:<correo>`, `ses:<token>` (60 días), `inv:<código>`, `reset:<token>`, `intentos:<x>`, `origen`.
- Por vendedora `u:<uid>:`: `datos` (config, clientes, cuentas con sus abonos; un solo documento con `rev` para detectar cambios desde otro dispositivo), `img:<id del artículo>` (foto JPEG ≤ ~150 KB), `rec:d:<fecha>` (marca de correo ya enviado).
- Cuenta: `{id, clienteId, articulos:[{id,nombre,cantidad,precio c/u (0 = sin precio),tieneImg}], articulo (título calculado, ej. "Perfume Dior, Perfume Chanel ×2"), detalle, frecuencia (semanal|quincenal|mensual|contado; `dias` = formato de una versión anterior, sigue funcionando), diaSemana (0 domingo … 6 sábado, solo semanal), diasMes (quincenal: 2 días como [15,30]; mensual: 1 día; un día que el mes no tiene cae el último día), primerPago (fecha desde la cual se cuenta; en contado es la fecha del pago), total, cuota, estado: activa|cancelada, tieneImg, abonos:[{id,nro,fecha,monto,nota}]}`. Hasta 20 artículos por cuenta; cada uno con su foto (`img:<id del artículo>`). Una cuenta del formato viejo (un `articulo` en texto) se convierte sola en un artículo cuyo id es el de la cuenta (`L.normalizarCuenta`, en cliente y servidor). El total es un monto que escribe la vendedora; si TODOS los artículos tienen precio, el formulario lo suma solo (cantidad × precio) al agregar/quitar/cambiar artículos, hasta que ella escriba el total a mano; entonces aparece el botón «Usar la suma». El saldo y el calendario **no se guardan**: se calculan en `public/logica.js`.

## Reglas de cálculo (`public/logica.js`)
- Formas de pago (desde dic 2026): **semanal** con día de la semana, **quincenal** con dos días del mes (15 y 30), **mensual** con un día del mes, **contado** (un pago por el total; cuota = total). Las cuentas viejas sin `diaSemana`/`diasMes` conservan el cálculo anterior (cada 7 días, cada 15 días, mismo día de cada mes); al editarlas el formulario propone el mismo día de la semana/mes para no mover fechas, salvo las quincenales viejas, que proponen 15 y 30.
- Pagos: `ceil(total / cuota)`; el último pago es lo que reste. Semanal = cada 7 días, quincenal = cada 15 días, mensual = mismo día de cada mes (si no existe, último día del mes).
- Los abonos se aplican en orden a las cuotas (el abono acumulado cubre la cuota 1, luego la 2…). Una cuota está **vencida** si su fecha es anterior a hoy y no está cubierta; **de hoy** si cae hoy. "Corresponde cobrar" = vencido + de hoy. Pagar de más adelanta cuotas futuras.
- El abono no puede superar el saldo. Cuenta cancelada o saldada no aparece en cobros.
- Moneda: solo colones (₡). Teléfono de 8 dígitos = Costa Rica (prefijo 506 editable en Ajustes).

## Funciones y decisiones
- **Comprobante**: tras registrar un abono se abre una ventana con el texto y un enlace `https://wa.me/<tel>?text=` (WhatsApp se abre con el mensaje listo; la vendedora toca enviar) y un botón para compartir una imagen (Web Share con archivo; si no hay, se descarga). El envío automático sin tocar nada solo sería con WhatsApp Business API de Meta (descartado por ahora).
- **Fotos**: se achican a 480 px / JPEG en el navegador. Sugerencia automática al terminar de escribir el artículo (`GET /api/imagenes?q=` consulta Pixabay (si hay `PIXABAY_API_KEY`) o Pexels con la llave del servidor, máx. 40 búsquedas/15 min por cuenta). La foto elegida se baja por `/api/imagen-remota` (solo `pixabay.com`, `cdn.pixabay.com` e `images.pexels.com`). Las sugerencias son fotos genéricas, no del producto exacto.
- **Correo diario** (cron cada 10 min, `wrangler.toml`): a la hora configurada (07:30 CR por defecto) manda atrasado + de hoy + total que corresponde; solo si hay algo que cobrar; una vez por día (`rec:d:`). Botón de prueba en Ajustes.
- Guardado: el cliente manda todo el documento (`PUT /api/datos` con `rev`); 409 si cambió en otro dispositivo (la página se recarga). Las fotos se suben después de guardar la cuenta.
- Respaldo JSON con fotos; restaurar reemplaza todo.
- Sin colores propios por ahora: grises, modo claro/oscuro/automático por dispositivo.

## Reglas críticas (KV real)
Workers KV limita a 1 escritura/borrado por segundo por clave, y las listas van atrasadas hasta ~1 min. Se usa `escribirConReintento`, `borrarClaves` tolerante y el borrado de cuenta es por tandas (el cliente de admin repite con pausa de 1,5 s). Correr `pruebas/kv-real.mjs` ante cualquier cambio que escriba o borre claves en bucle. Un índice `email:` no prueba que algo esté ocupado (`correoOcupado`).

## Pendientes / ideas
- Probar en celular real: instalar en pantalla de inicio, compartir imagen a WhatsApp, enlace `wa.me`, foto desde la cámara, aspecto.
- Probar con las llaves reales: Resend (correo de prueba) y Pixabay.
- Ideas sin pedir: recordatorio de cobro por WhatsApp al cliente (texto "tu pago de ₡X vence…"), segunda moneda ($), intereses/recargos por atraso, ver el total cobrado por mes, colores propios, notificaciones push (PWA + VAPID), pantalla de ayuda para vendedoras.
- La guía para vendedoras está en `GUIA_USUARIOS.md` (texto; aún no hay página `/ayuda.html`).

import fs from 'fs';
import { JSDOM } from 'jsdom';
import { onRequest } from './api.mjs';

// KV ideal en memoria + la API real conectada al "fetch" de la página
const store = new Map();
const KV = { get: async (k) => (store.has(k) ? store.get(k) : null), put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); },
  list: async ({ prefix, limit = 1000 }) => { const ks = [...store.keys()].filter((k) => k.startsWith(prefix)).sort(); return { keys: ks.slice(0, limit).map((name) => ({ name })), list_complete: true }; } };
const env = { CUENTAS_KV: KV, CLAVE_EDICION: 'admin123' };
const llamar = async (m, p, b, h = {}) => {
  const url = new URL('https://cuentas.test' + p);
  if (b) h['content-type'] = 'application/json';
  return onRequest({ request: new Request(url, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }), env, params: { path: url.pathname.slice(5).split('/').filter(Boolean) } });
};
let fallas = 0, buenas = 0;
const ok = (c, m) => { if (c) buenas++; else { fallas++; console.log('FALLA', m); } };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperar(f, ms = 3000) { const t = Date.now(); while (Date.now() - t < ms) { try { const v = f(); if (v) return v; } catch (e) { /* aún no */ } await dormir(15); } return null; }

const [, invj] = [0, await (await llamar('POST', '/api/admin/invitaciones', { nota: 't' }, { 'x-clave': 'admin123' })).json()];

const dom = new JSDOM(fs.readFileSync('public/index.html', 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, ''), { url: 'https://cuentas.test/', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
const registrados = [];
w.fetch = async (url, o = {}) => {
  const u = new URL(url, 'https://cuentas.test');
  const r = await llamar(o.method || 'GET', u.pathname + u.search, o.body ? JSON.parse(o.body) : undefined, Object.assign({}, o.headers));
  registrados.push(`${o.method || 'GET'} ${u.pathname}`);
  return r;
};
w.confirm = () => true; w.alert = (t) => { console.log('ALERT', t); }; w.prompt = () => 'BORRAR';
w.scrollTo = () => {};
for (const s of ['modo.js', 'logica.js', 'ver-clave.js', 'app.js']) w.eval(fs.readFileSync('public/' + s, 'utf8'));
const $ = (s, r) => (r || w.document).querySelector(s);
const $$ = (s, r) => [...(r || w.document).querySelectorAll(s)];
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const poner = (sel, v, r) => { const el = $(sel, r); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); };
const enviar = (form) => form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---- entrada
ok(!$('#login').classList.contains('oculto') && !$('#f-entrar').classList.contains('oculto'), 'sin sesión: muestra la entrada');
click($('[data-ir=f-crear]')); ok(!$('#f-crear').classList.contains('oculto') && $('#f-entrar').classList.contains('oculto'), 'ir a crear cuenta');
ok($$('.pass-ver').length >= 3, 'botón Ver en las contraseñas');
poner('#r-codigo', 'MALO1234'); poner('#r-nombre', 'Tienda Laura'); poner('#r-email', 'laura@x.com'); poner('#r-clave', 'clave-segura-1');
enviar($('#f-crear')); ok(await esperar(() => $('#f-crear .error').textContent.includes('no existe')), 'código malo: muestra el error');
poner('#r-codigo', invj.codigo); enviar($('#f-crear'));
ok(await esperar(() => !$('#app').classList.contains('oculto')), 'registro entra a la app');
ok(w.localStorage.getItem('cuentas_sesion'), 'sesión guardada');
ok($('#titulo').textContent === 'Cobros de hoy' && $('#contenido').textContent.includes('Bienvenida'), 'pantalla Hoy con bienvenida');

// ---- cliente
click($('#nav [data-vista=clientes]'));
ok($('#contenido').textContent.includes('Todavía no tenés clientes'), 'clientes vacío');
click($('[data-acc=nuevo-cliente]'));
const fk = $('.fondo-modal'); ok(!!fk, 'abre formulario de cliente');
poner('#k-nombre', 'Ana Pérez', fk); poner('#k-tel', '8888-1234', fk); enviar($('form', fk));
ok(await esperar(() => $('#titulo').textContent === 'Ana Pérez'), 'crea el cliente y entra a su carpeta');
ok(!$('.fondo-modal'), 'cierra el formulario');
ok(await esperar(() => $('#guardado').textContent.includes('Guardado')), 'guardado en el servidor');

// ---- cuenta
click($('[data-acc=nueva-cuenta]'));
let fc = $('.fondo-modal');
poner('.a-nom', 'Olla de presión <b>', fc); poner('#c-total', '100000', fc); poner('#c-n', '4', fc);
ok($('#c-cuota', fc).value === '25000', 'pagos → monto de cada pago (₡25000)');
ok($('#c-calc', fc).textContent.includes('4 pagos') && $('#c-calc', fc).textContent.includes('25'), 'resumen de la cuenta: ' + $('#c-calc', fc).textContent);
poner('#c-cuota', '30000', fc); ok($('#c-n', fc).value === '4' && $('#c-calc', fc).textContent.includes('el último'), 'monto de pago → cantidad de pagos, con último pago distinto');
poner('#c-total', '90000', fc); ok($('#c-n', fc).value === '3', 'cambiar el total recalcula con el último dato escrito');
poner('#c-frec', 'mensual', fc);
const primerSugerido = $('#c-primer', fc).value;
ok(/^\d{4}-\d{2}-\d{2}$/.test(primerSugerido) && primerSugerido > hoy(), 'primer pago sugerido hacia adelante');
poner('#c-primer', (() => { const d = new Date(); d.setDate(d.getDate() - 40); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })(), fc);
poner('#c-frec', 'semanal', fc);
click($('.a-buscar', fc)); ok(await esperar(() => $('.toast')), 'sin Pexels: avisa que la búsqueda no está activada');
enviar($('form', fc));
ok(await esperar(() => $('#titulo').textContent.startsWith('Olla')), 'crea la cuenta y la abre');
ok($('#contenido').textContent.includes('Olla de presión <b>') && !$('#contenido b', $('#contenido')) || !$('#contenido').innerHTML.includes('<b>Olla'), 'el nombre del artículo se escapa');
let txt = $('#contenido').textContent;
ok(txt.includes('Atrasada') && txt.includes('Saldo') && txt.includes('Calendario de pagos'), 'cuenta con 40 días de atraso aparece atrasada');
ok($$('table.lista tr.vencida').length === 3, 'calendario: 3 pagos vencidos');
await esperar(() => $('#guardado').textContent.includes('Guardado'));
const d0 = await (await llamar('GET', '/api/datos', null, { authorization: 'Bearer ' + w.localStorage.getItem('cuentas_sesion') })).json();
ok(d0.cuentas.length === 1 && d0.cuentas[0].total === 90000 && d0.cuentas[0].cuota === 30000 && d0.cuentas[0].frecuencia === 'semanal', 'la cuenta quedó guardada en el servidor');

// ---- abono
click($('[data-acc=abonar]'));
let fa = $('.fondo-modal');
ok($('#b-monto', fa).value === '30000', 'abono sugerido = lo que falta del próximo pago');
poner('#b-monto', '95000', fa); enviar($('form', fa)); ok($('.error', fa).textContent.includes('mayor al saldo'), 'no deja abonar más que el saldo');
poner('#b-monto', '30000', fa); poner('#b-nota', 'SINPE', fa); enviar($('form', fa));
ok(await esperar(() => $('.fondo-modal pre')), 'después del abono ofrece el comprobante');
const pre = $('.fondo-modal pre').textContent;
ok(pre.includes('Abono recibido: ₡30') && pre.includes('Saldo pendiente: ₡60') && pre.includes('Recibo N° 1') && pre.includes('Tienda Laura'), 'texto del comprobante');
const wa = $('.fondo-modal a.verde');
ok(wa.href.startsWith('https://wa.me/50688881234?text=') && decodeURIComponent(wa.href).includes('Olla de presión'), 'enlace de WhatsApp al número del cliente (con 506)');
click($('.fondo-modal [data-cerrar]')); ok(!$('.fondo-modal'), 'cerrar comprobante');
txt = $('#contenido').textContent;
ok(txt.includes('Abonos (1)') && txt.includes('33% pagado'), 'abono en la lista y barra de avance');
ok($$('table.lista tr.pagada').length === 1, 'primer pago marcado como pagado');
// editar abono y eliminarlo
click($('[data-acc=editar-abono]')); fa = $('.fondo-modal'); poner('#b-monto', '20000', fa); enviar($('form', fa));
ok(await esperar(() => w.__app.S.cuentas[0].abonos[0].monto === 20000 && $('#contenido').textContent.includes('Abonos (1)')), 'editar abono');
click($('[data-acc=comprobante]')); ok(!!$('.fondo-modal pre'), 'reabrir comprobante de un abono'); click($('.fondo-modal [data-cerrar]'));
click($('[data-acc=estado-cuenta]')); ok($('.fondo-modal pre').textContent.includes('ESTADO DE CUENTA') && $('.fondo-modal pre').textContent.includes('•'), 'estado de cuenta'); click($('.fondo-modal [data-cerrar]'));

// comprobante como imagen: jsdom no dibuja, se registran los textos que se escribirían en el lienzo
{ const textos = []; const ctx = new Proxy({ fillText: (t) => textos.push(t) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  w.HTMLCanvasElement.prototype.getContext = () => ctx;
  const c0 = w.__app.S.cuentas[0];
  let falla = null; try { w.__app.dibujarComprobante(w.__app.cliente(c0.clienteId), c0, c0.abonos[0]); } catch (e) { falla = e; }
  ok(!falla, 'dibujar comprobante sin errores ' + (falla || ''));
  const t = textos.join('|');
  ok(t.includes('Tienda Laura') && t.includes('Ana Pérez') && t.includes('Olla de presión') && t.includes('ABONO RECIBIDO') && t.includes('SALDO PENDIENTE') && t.includes('Próximo pago') && t.includes('Recibo N° 1'), 'el comprobante en imagen trae los datos: ' + t.slice(0, 200)); }

// ---- cuenta con dos perfumes
click($('#nav [data-vista=clientes]')); click($('[data-acc=ver-cliente]'));
click($('[data-acc=nueva-cuenta]')); let fp = $('.fondo-modal');
poner('.a-nom', 'Perfume Dior', fp); poner('.a-precio', '45000', fp);
click($('#c-mas', fp)); ok($$('.art', fp).length === 2, 'agregar otro artículo');
const filas = $$('.art', fp);
poner('.a-nom', 'Perfume Chanel', filas[1]); poner('.a-cant', '2', filas[1]); poner('.a-precio', '30000', filas[1]);
ok($('#c-total', fp).value === '105000' && $('#c-suma', fp).textContent.includes('105'), 'el total se suma solo (45.000 + 2 × 30.000)');
poner('#c-total', '100000', fp); poner('.a-precio', '31000', $$('.art', fp)[1]); ok($('#c-total', fp).value === '100000', 'si la vendedora cambió el total a mano, no se pisa');
poner('#c-n', '4', fp); poner('#c-primer', '2030-01-10', fp);
enviar($('form', fp));
ok(await esperar(() => $('#titulo').textContent === 'Perfume Dior, Perfume Chanel ×2'), 'la cuenta muestra los dos artículos en el título');
ok($('#contenido').textContent.includes('Artículos (2)') && $('#contenido').textContent.includes('Perfume Chanel'), 'lista de artículos en la cuenta');
click($('[data-acc=abonar]')); let fq = $('.fondo-modal'); poner('#b-monto', '25000', fq); enviar($('form', fq));
ok(await esperar(() => $('.fondo-modal pre')), 'comprobante de cuenta con dos artículos');
ok($('.fondo-modal pre').textContent.includes('Artículos:') && $('.fondo-modal pre').textContent.includes('• 2 × Perfume Chanel'), 'el comprobante lista los dos perfumes');
click($('.fondo-modal [data-cerrar]'));
click($('[data-acc=editar-cuenta]')); fp = $('.fondo-modal');
ok($$('.a-nom', fp).map((x) => x.value).join() === 'Perfume Dior,Perfume Chanel', 'editar muestra los dos artículos');
click($$('.a-del', fp)[1]); ok($$('.art', fp).length === 1 && !$('.a-del', fp), 'quitar un artículo (el último ya no se puede quitar)');
enviar($('form', fp));
ok(await esperar(() => $('#titulo').textContent === 'Perfume Dior'), 'queda un solo artículo');
click($('#btn-atras')); click($('[data-acc=alternar-cuenta]') || $('[data-acc=ver-cuenta]'));
await esperar(() => $('#guardado').textContent.includes('Guardado'));
w.__app.S.cuentas = w.__app.S.cuentas.filter((c) => c.articulo !== 'Perfume Dior'); w.__app.ir('hoy');
await new Promise((r) => setTimeout(r, 50));
// ---- suma automática del total con varios artículos
{ click($('#nav [data-vista=clientes]')); click($('[data-acc=ver-cliente]'));
  click($('[data-acc=nueva-cuenta]')); const fs2 = $('.fondo-modal');
  poner('.a-nom', 'Perfume A', fs2); click($('#c-mas', fs2)); poner('.a-nom', 'Perfume B', $$('.art', fs2)[1]);
  poner('.a-precio', '20000', $$('.art', fs2)[0]);
  ok($('#c-suma', fs2).textContent.includes('Escribí el precio de cada artículo') && $('#c-total', fs2).value === '', 'con un precio faltante avisa y no suma');
  poner('.a-precio', '35000', $$('.art', fs2)[1]);
  ok($('#c-total', fs2).value === '55000' && $('#c-suma', fs2).textContent.includes('55'), 'con todos los precios, el total se suma solo');
  poner('.a-cant', '2', $$('.art', fs2)[0]); ok($('#c-total', fs2).value === '75000', 'cambiar la cantidad actualiza el total (2 × 20.000 + 35.000)');
  click($('#c-mas', fs2)); ok($('#c-total', fs2).value === '75000', 'un artículo nuevo sin precio no borra la suma');
  poner('.a-precio', '10000', $$('.art', fs2)[2]); ok($('#c-total', fs2).value === '85000', 'tercer artículo con precio suma al total');
  click($$('.a-del', fs2)[2]); ok($('#c-total', fs2).value === '75000', 'quitar un artículo resta del total');
  poner('#c-total', '70000', fs2); ok(!$('#c-usar-suma', fs2).classList.contains('oculto'), 'si escribió otro total, ofrece usar la suma');
  poner('.a-precio', '36000', $$('.art', fs2)[1]); ok($('#c-total', fs2).value === '70000', 'un total escrito a mano no se pisa');
  click($('#c-usar-suma', fs2)); ok($('#c-total', fs2).value === '76000' && $('#c-usar-suma', fs2).classList.contains('oculto'), 'botón "usar la suma"');
  click($('.fondo-modal [data-cerrar]')); }
// ---- cuenta con días fijos (15 y 30)
click($('#nav [data-vista=clientes]')); click($('[data-acc=ver-cliente]'));
click($('[data-acc=nueva-cuenta]')); let fd = $('.fondo-modal');
ok($('#c-dias-caja', fd).classList.contains('oculto'), 'los días fijos están ocultos con pago semanal');
poner('.a-nom', 'Perfume Versace', fd); poner('#c-total', '60000', fd); poner('#c-frec', 'dias', fd);
ok(!$('#c-dias-caja', fd).classList.contains('oculto') && $('#c-dias', fd).value === '15, 30', 'elegir días fijos muestra 15, 30 por defecto');
ok($('#c-primer-et', fd).textContent.includes('Contar desde'), 'la fecha pasa a "Contar desde"');
poner('#c-primer', '2030-01-10', fd); poner('#c-n', '3', fd);
ok($('#c-calc', fd).textContent.includes('15/01/2030') && $('#c-calc', fd).textContent.includes('15/02/2030'), 'resumen con las fechas 15 y 30: ' + $('#c-calc', fd).textContent);
click($('[data-dias="1, 15"]', fd)); ok($('#c-dias', fd).value === '1, 15' && $('#c-calc', fd).textContent.includes('15/01/2030'), 'botones rápidos de días');
poner('#c-dias', '15, 30', fd);
poner('#c-dias', 'xx', fd); enviar($('form', fd)); ok($('.error', fd).textContent.includes('días del mes'), 'exige días válidos');
poner('#c-dias', '15 y 30', fd); enviar($('form', fd));
ok(await esperar(() => $('#titulo').textContent === 'Perfume Versace'), 'cuenta con días fijos creada');
ok($('#contenido').textContent.includes('Los 15 y 30 de cada mes') && $$('table.lista tr').length >= 3, 'la cuenta muestra los días de pago');
const cd = w.__app.S.cuentas.find((c) => c.articulo === 'Perfume Versace');
ok(cd.frecuencia === 'dias' && JSON.stringify(cd.diasMes) === '[15,30]' && L_ok(cd), 'días guardados en la cuenta');
function L_ok(c) { return w.Logica.calendario(c).map((x) => x.fecha).join() === '2030-01-15,2030-01-30,2030-02-15'; }
click($('[data-acc=editar-cuenta]')); fd = $('.fondo-modal'); ok($('#c-dias', fd).value === '15, 30' && $('#c-frec', fd).value === 'dias', 'editar conserva los días');
click($('.fondo-modal [data-cerrar]'));
click($('[data-acc=borrar-cuenta]'));
await esperar(() => $('#guardado').textContent.includes('Guardado'));
// ---- editar no cambia el monto de cada pago (85.000 en 9 pagos de 10.000, el último de 5.000)
{ const c9 = { id: 'cuenta-edicion1', clienteId: w.__app.S.clientes[0].id, articulos: [{ id: 'art-edicion-01', nombre: 'Perfume 212', cantidad: 1, precio: 0, tieneImg: false }], articulo: 'Perfume 212', detalle: '', frecuencia: 'quincenal', diasMes: [], primerPago: '2030-01-10', total: 85000, cuota: 10000, estado: 'activa', creada: 1, abonos: [] };
  w.__app.S.cuentas.push(c9); w.__app.ir('cuenta', c9.clienteId, c9.id);
  click($('[data-acc=editar-cuenta]')); const fe = $('.fondo-modal');
  ok($('#c-cuota', fe).value === '10000' && $('#c-n', fe).value === '9', 'al editar se conserva el monto de cada pago (10000 en 9 pagos)');
  poner('#c-total', '90000', fe); ok($('#c-cuota', fe).value === '10000' && $('#c-n', fe).value === '9', 'cambiar el total mantiene el pago y recalcula la cantidad');
  click($('.fondo-modal [data-cerrar]'));
  w.__app.S.cuentas = w.__app.S.cuentas.filter((c) => c.id !== c9.id); w.__app.ir('clientes'); }
// ---- Hoy
click($('#nav [data-vista=hoy]'));
ok($$('.fila-item.atrasada').length === 1 && $('.resumen').textContent.includes('Atrasado'), 'Hoy lista la cuenta atrasada');
ok(!$('#b-hoy').classList.contains('oculto') && $('#b-hoy').textContent === '1', 'badge con la cantidad de cobros');
click($('[data-acc=abonar]')); fa = $('.fondo-modal'); ok(!!fa && $('h2', fa).textContent.includes('Registrar abono'), 'abonar desde Hoy');
poner('#b-monto', '70000', fa); enviar($('form', fa));
ok(await esperar(() => $('.fondo-modal pre')), 'comprobante al saldar'); ok($('.fondo-modal pre').textContent.includes('cancelada en su totalidad'), 'comprobante dice cuenta cancelada');
click($('.fondo-modal [data-cerrar]'));
ok($('#contenido').textContent.includes('No tenés cobros pendientes'), 'cuenta saldada ya no se cobra');

// ---- clientes
click($('#nav [data-vista=clientes]'));
ok($('#lista-clientes').textContent.includes('Ana Pérez') && $('#lista-clientes').textContent.includes('0 cuentas activas'), 'lista de clientes con cuentas activas');
poner('#buscar', 'zzz'); ok($('#lista-clientes').textContent.includes('No hay clientes'), 'buscar sin resultados');
poner('#buscar', 'ana'); ok($('#lista-clientes').textContent.includes('Ana Pérez'), 'buscar por nombre');
click($('[data-acc=ver-cliente]')); ok(!!$('#btn-atras') && !$('#btn-atras').classList.contains('oculto'), 'botón volver visible');
ok($('#contenido').textContent.includes('Pagada'), 'cuenta pagada en la carpeta del cliente');
click($('[data-acc=ver-cuenta]')); click($('#btn-atras')); ok($('#titulo').textContent === 'Ana Pérez', 'volver de la cuenta al cliente');
click($('[data-acc=ver-cuenta]'));
click($('[data-acc=alternar-cuenta]')); ok($('#contenido').textContent.includes('Cancelada') && $('[data-acc=alternar-cuenta]').textContent === 'Reactivar', 'cancelar cuenta');
click($('[data-acc=alternar-cuenta]'));

// ---- ajustes
click($('#nav [data-vista=ajustes]'));
poner('#a-negocio', 'Mi Tienda', undefined); poner('#a-hora', '08:15'); $('#a-rec').checked = true;
click($('[data-acc=guardar-ajustes]'));
ok(await esperar(() => [...$$('.toast')].some((t) => t.textContent.includes('Ajustes guardados'))), 'guardar ajustes');
const d1 = await (await llamar('GET', '/api/datos', null, { authorization: 'Bearer ' + w.localStorage.getItem('cuentas_sesion') })).json();
ok(d1.config.negocio === 'Mi Tienda' && d1.config.recordatorio.hora === '08:15', 'ajustes en el servidor');
poner('#a-modo', 'oscuro'); ok(w.document.documentElement.getAttribute('data-modo') === 'oscuro', 'modo oscuro');
poner('#a-modo', 'claro');
click($('[data-acc=correo-prueba]')); ok(await esperar(() => [...$$('.toast')].some((t) => t.textContent.includes('todavía no está activado'))), 'prueba de correo sin Resend explica');

// ---- respaldo
let descargado = null;
w.URL.createObjectURL = (b) => { descargado = b; return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
w.HTMLAnchorElement.prototype.click = function () {};
click($('[data-acc=exportar]')); ok(await esperar(() => descargado), 'exportar respaldo');
const resp = JSON.parse(await new Promise((r) => { const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(descargado); }));
ok(resp.app === 'cuentas-clientes' && resp.clientes.length === 1 && resp.cuentas.length === 1 && resp.cuentas[0].abonos.length === 2, 'respaldo con clientes, cuentas y abonos');
// importar un respaldo con otro cliente
const resp2 = { ...resp, clientes: [{ id: 'cliente-aaaaaa', nombre: 'Beto', telefono: '', notas: '' }], cuentas: [{ ...resp.cuentas[0], id: 'cuenta-bbbbbb', clienteId: 'cliente-aaaaaa', abonos: [] }] };
const archivo = { text: async () => JSON.stringify(resp2) };
const input = $('#a-archivo'); Object.defineProperty(input, 'files', { value: [archivo], configurable: true }); input.dispatchEvent(new w.Event('change', { bubbles: true }));
ok(await esperar(() => w.__app.S.clientes.length === 1 && w.__app.S.clientes[0].nombre === 'Beto'), 'importar respaldo reemplaza los datos');
ok(await esperar(() => w.__app.S.rev >= 2), 'respaldo importado se guardó');
const d2 = await (await llamar('GET', '/api/datos', null, { authorization: 'Bearer ' + w.localStorage.getItem('cuentas_sesion') })).json();
ok(d2.clientes[0].nombre === 'Beto' && d2.cuentas.length === 1, 'respaldo importado en el servidor');
const malo = { text: async () => '{"hola":1}' };
const input2 = $('#a-archivo');
Object.defineProperty(input2, 'files', { value: [malo], configurable: true }); input2.dispatchEvent(new w.Event('change', { bubbles: true }));
ok(await esperar(() => [...$$('.toast')].some((t) => t.textContent.includes('no es un respaldo'))), 'rechaza archivos que no son respaldo');

// ---- borrar cliente con cuentas
click($('#nav [data-vista=clientes]')); click($('[data-acc=ver-cliente]'));
click($('[data-acc=borrar-cliente]'));
ok(w.__app.S.clientes.length === 0 && w.__app.S.cuentas.length === 0 && $('#titulo').textContent === 'Clientes', 'eliminar cliente borra sus cuentas');
await esperar(() => $('#guardado').textContent.includes('Guardado'));

// ---- salir y volver a entrar
click($('#nav [data-vista=ajustes]')); click($('[data-acc=salir]'));
ok(await esperar(() => !$('#login').classList.contains('oculto')) && !w.localStorage.getItem('cuentas_sesion'), 'cerrar sesión');
poner('#e-email', 'laura@x.com'); poner('#e-clave', 'mala-clave-1'); enviar($('#f-entrar')); ok(await esperar(() => $('#f-entrar .error').textContent.includes('incorrectos')), 'login malo muestra el error');
poner('#e-clave', 'clave-segura-1'); enviar($('#f-entrar')); ok(await esperar(() => !$('#app').classList.contains('oculto')), 'volver a entrar');

console.log(`app-dom: ${buenas} bien, ${fallas} mal`);
process.exit(fallas ? 1 : 0);

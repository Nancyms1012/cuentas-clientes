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
ok(!$('#c-caja-mensual', fc).classList.contains('oculto') && $('#c-caja-semanal', fc).classList.contains('oculto'), 'mensual muestra el día del mes');
ok($('#c-primer', fc).value === hoy(), 'la fecha de inicio parte de hoy');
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
// ---- formas de pago: quincenal 15 y 30, semanal con día, mensual con día, contado
{ click($('#nav [data-vista=clientes]')); click($('[data-acc=ver-cliente]'));
  click($('[data-acc=nueva-cuenta]')); let fd = $('.fondo-modal');
  const opciones = $$('#c-frec option', fd).map((o) => o.value).join();
  ok(opciones === 'semanal,quincenal,mensual,contado', 'las formas de pago son semanal, quincenal, mensual y contado');
  ok(!$('#c-caja-semanal', fd).classList.contains('oculto') && $('#c-caja-dias', fd).classList.contains('oculto') && $('#c-caja-mensual', fd).classList.contains('oculto'), 'semanal muestra el día de la semana');
  poner('.a-nom', 'Perfume Versace', fd); poner('#c-total', '60000', fd); poner('#c-primer', '2030-01-10', fd); poner('#c-n', '4', fd);
  poner('#c-dsem', '1', fd); // lunes; 2030-01-10 es jueves
  ok($('#c-calc', fd).textContent.includes('14/01/2030') && $('#c-calc', fd).textContent.includes('04/02/2030'), 'semanal los lunes: ' + $('#c-calc', fd).textContent);
  poner('#c-frec', 'quincenal', fd);
  ok(!$('#c-caja-dias', fd).classList.contains('oculto') && $('#c-caja-semanal', fd).classList.contains('oculto') && $('#c-dias', fd).value === '15, 30', 'quincenal muestra 15, 30 por defecto');
  ok($('#c-calc', fd).textContent.includes('del 15/01/2030 al 28/02/2030'), 'quincenal 15 y 30: ' + $('#c-calc', fd).textContent);
  click($('[data-dias="1, 16"]', fd)); ok($('#c-dias', fd).value === '1, 16' && $('#c-calc', fd).textContent.includes('16/01/2030'), 'botones rápidos de días');
  poner('#c-dias', '15', fd); ok($('#c-calc', fd).textContent.includes('dos días'), 'quincenal exige dos días');
  enviar($('form', fd)); ok($('.error', fd).textContent.includes('dos días'), 'no guarda quincenal con un solo día');
  poner('#c-dias', '15 y 30', fd);
  poner('#c-frec', 'mensual', fd); poner('#c-dia-m', '30', fd);
  ok($('#c-calc', fd).textContent.includes('del 30/01/2030 al 30/04/2030'), 'mensual el 30: ' + $('#c-calc', fd).textContent);
  click($('[data-dia-m="15"]', fd)); ok($('#c-dia-m', fd).value === '15' && $('#c-calc', fd).textContent.includes('15/01/2030'), 'botones rápidos del día del mes');
  poner('#c-dia-m', '40', fd); enviar($('form', fd)); ok($('.error', fd).textContent.includes('día del mes'), 'no guarda un día inválido');
  poner('#c-dia-m', '15', fd);
  poner('#c-frec', 'contado', fd);
  ok($('#c-caja-n', fd).classList.contains('oculto') && $('#c-primer-et', fd).textContent === 'Fecha del pago', 'contado oculta pagos y cuota; la fecha es la del pago');
  ok($('#c-calc', fd).textContent === '1 pago de ₡60 000 el 10/01/2030' || $('#c-calc', fd).textContent.startsWith('1 pago de'), 'contado: un solo pago');
  poner('#c-frec', 'quincenal', fd); poner('#c-dias', '15, 30', fd);
  enviar($('form', fd));
  ok(await esperar(() => $('#titulo').textContent === 'Perfume Versace'), 'cuenta quincenal creada');
  ok($('#contenido').textContent.includes('Quincenal · los 15 y 30 de cada mes'), 'la cuenta muestra los días de pago');
  const cd = w.__app.S.cuentas.find((c) => c.articulo === 'Perfume Versace');
  ok(cd.frecuencia === 'quincenal' && JSON.stringify(cd.diasMes) === '[15,30]' && w.Logica.calendario(cd).map((x) => x.fecha).join() === '2030-01-15,2030-01-30,2030-02-15,2030-02-28', 'guardada con 15 y 30');
  click($('[data-acc=editar-cuenta]')); fd = $('.fondo-modal'); ok($('#c-dias', fd).value === '15, 30' && $('#c-frec', fd).value === 'quincenal', 'editar conserva los días');
  poner('#c-frec', 'contado', fd); poner('#c-primer', '2030-03-01', fd); enviar($('form', fd));
  ok(await esperar(() => w.__app.S.cuentas.find((c) => c.articulo === 'Perfume Versace').frecuencia === 'contado'), 'cambiar a contado');
  const cc = w.__app.S.cuentas.find((c) => c.articulo === 'Perfume Versace');
  ok(cc.cuota === 60000 && w.Logica.calendario(cc).length === 1 && $('#contenido').textContent.includes('Contado (un solo pago)') && !$('#contenido').textContent.includes('por pago'), 'contado: un pago por el total');
  click($('[data-acc=borrar-cuenta]'));
  await esperar(() => $('#guardado').textContent.includes('Guardado')); }
// editar una cuenta vieja (semanal sin día, mensual sin día) no mueve sus fechas
{ const base = { clienteId: w.__app.S.clientes[0].id, articulos: [{ id: 'art-vieja-0001', nombre: 'Vieja', cantidad: 1, precio: 0, tieneImg: false }], articulo: 'Vieja', detalle: '', diasMes: [], total: 30000, cuota: 10000, estado: 'activa', creada: 1, abonos: [] };
  const v1 = { ...base, id: 'cuenta-vieja-001', frecuencia: 'semanal', primerPago: '2030-01-10' }; // jueves
  const v2 = { ...base, id: 'cuenta-vieja-002', articulos: [{ id: 'art-vieja-0002', nombre: 'Vieja2', cantidad: 1, precio: 0, tieneImg: false }], frecuencia: 'mensual', primerPago: '2030-01-20' };
  w.__app.S.cuentas.push(v1, v2);
  w.__app.ir('cuenta', v1.clienteId, v1.id); click($('[data-acc=editar-cuenta]')); let fv = $('.fondo-modal');
  ok($('#c-dsem', fv).value === '4' && $('#c-calc', fv).textContent.includes('10/01/2030') && $('#c-calc', fv).textContent.includes('24/01/2030'), 'cuenta semanal vieja: se propone el mismo día (jueves)');
  click($('.fondo-modal [data-cerrar]'));
  w.__app.ir('cuenta', v2.clienteId, v2.id); click($('[data-acc=editar-cuenta]')); fv = $('.fondo-modal');
  ok($('#c-dia-m', fv).value === '20' && $('#c-calc', fv).textContent.includes('20/01/2030') && $('#c-calc', fv).textContent.includes('20/03/2030'), 'cuenta mensual vieja: se propone el mismo día (20)');
  click($('.fondo-modal [data-cerrar]'));
  w.__app.S.cuentas = w.__app.S.cuentas.filter((c) => c.id !== v1.id && c.id !== v2.id); w.__app.ir('clientes'); }
// ---- próximos cobros por fecha en Hoy
{ const c1 = w.__app.S.clientes[0];
  const mk = (id, art, extra) => ({ id, clienteId: c1.id, articulos: [{ id: 'art-' + id.slice(-8), nombre: art, cantidad: 1, precio: 0, tieneImg: false }], articulo: art, detalle: '', total: 30000, cuota: 10000, estado: 'activa', creada: 1, abonos: [], diasMes: [], ...extra });
  const fut = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const p1 = mk('cuenta-prox-0001', 'Perfume Uno', { frecuencia: 'semanal', primerPago: fut(2) }), p2 = mk('cuenta-prox-0002', 'Perfume Dos', { frecuencia: 'semanal', primerPago: fut(2) });
  w.__app.S.cuentas.push(p1, p2); click($('#nav [data-vista=hoy]'));
  const tx = $('#contenido').textContent;
  ok(tx.includes('Próximos cobros') && tx.includes('Perfume Uno') && tx.includes('Perfume Dos') && tx.includes('pago 1'), 'Hoy lista los próximos cobros');
  const gr = $$('.grupo-fecha'); ok(gr.length >= 1 && gr[0].textContent.includes('₡20 000') || gr[0].textContent.includes('20'), 'agrupados por fecha con el total de cada día');
  ok($$('.grupo-fecha').filter((g) => g.textContent.includes(w.Logica.fechaCorta(fut(2)))).length === 1, 'las dos cuentas de la misma fecha van bajo un solo encabezado');
  ok(tx.indexOf('Atrasados y de hoy') < tx.indexOf('Próximos cobros'), 'primero lo atrasado y de hoy, después lo que viene');
  ok(tx.includes('próximos 7 días'), 'el título dice que son los próximos 7 días');
  const lejos = mk('cuenta-prox-0003', 'Perfume Lejano', { frecuencia: 'semanal', primerPago: fut(12) });
  w.__app.S.cuentas.push(lejos); w.__app.render();
  ok(!$('#contenido').textContent.includes('Perfume Lejano') && $('#contenido').textContent.includes('Perfume Uno'), 'un pago a más de 7 días no se muestra, los de esta semana sí');
  w.__app.S.cuentas = w.__app.S.cuentas.filter((c) => c !== p1 && c !== p2); w.__app.render();
  ok(!$('#contenido').textContent.includes('Próximos cobros') && !$$('.grupo-fecha').length && !$('#contenido').textContent.includes('Perfume Lejano'), 'sin pagos en 7 días no aparece la sección');
  w.__app.S.cuentas = w.__app.S.cuentas.filter((c) => c !== lejos); w.__app.render(); }
// ---- abonos colapsables: primero el último
{ const cl = w.__app.S.clientes[0];
  const ca = { id: 'cuenta-abonos-01', clienteId: cl.id, articulos: [{ id: 'art-abonos-001', nombre: 'Perfume Abonos', cantidad: 1, precio: 0, tieneImg: false }], articulo: 'Perfume Abonos', detalle: '', diasMes: [], frecuencia: 'semanal', primerPago: '2030-01-10', total: 100000, cuota: 10000, estado: 'activa', creada: 1,
    abonos: [{ id: 'abono-aaaaaa01', nro: 1, fecha: '2030-01-10', monto: 10000, nota: 'uno' }, { id: 'abono-aaaaaa03', nro: 3, fecha: '2030-01-24', monto: 30000, nota: 'tres' }, { id: 'abono-aaaaaa02', nro: 2, fecha: '2030-01-17', monto: 20000, nota: 'dos' }] };
  w.__app.S.cuentas.push(ca); w.__app.ir('cuenta', cl.id, ca.id);
  const filasAb = () => $$('.cuenta-cols > div')[1].querySelectorAll('table.lista')[0].querySelectorAll('tr');
  ok(filasAb().length === 1 && filasAb()[0].textContent.includes('tres'), 'abonos: de entrada solo se ve el último (por fecha)');
  ok($('[data-acc=alternar-abonos]').textContent.includes('Ver todos (3)') && $$('.cuenta-cols > div')[1].textContent.includes('Último abono'), 'abonos: botón para ver todos');
  click($('[data-acc=alternar-abonos]'));
  ok(filasAb().length === 3 && [...filasAb()].map((r) => /uno|dos|tres/.exec(r.textContent)[0]).join() === 'tres,dos,uno', 'abonos: al abrir se ven todos, del más nuevo al más viejo');
  ok($('[data-acc=alternar-abonos]').textContent.includes('Ocultar'), 'abonos: botón para ocultar');
  click($('[data-acc=editar-abono]')); const fab = $('.fondo-modal'); poner('#b-nota', 'tres editado', fab); enviar($('form', fab));
  ok(await esperar(() => w.__app.S.cuentas.find((c) => c.id === ca.id).abonos.some((a) => a.nota === 'tres editado')) && filasAb().length === 3, 'abonos: al guardar un cambio la lista sigue abierta');
  click($('[data-acc=alternar-abonos]')); ok(filasAb().length === 1, 'abonos: se vuelve a cerrar');
  w.__app.ir('clientes'); w.__app.ir('cuenta', cl.id, ca.id); ok(filasAb().length === 1, 'abonos: al volver a entrar a la cuenta está cerrado');
  w.__app.S.cuentas = w.__app.S.cuentas.filter((c) => c.id !== ca.id); w.__app.ir('clientes');
  await esperar(() => $('#guardado').textContent.includes('Guardado')); }
// ---- Hoy
click($('#nav [data-vista=hoy]'));
ok($$('.fila-item.atrasada').length === 1 && $('.resumen').textContent.includes('Atrasado'), 'Hoy lista la cuenta atrasada');
ok(!$('#b-hoy').classList.contains('oculto') && $('#b-hoy').textContent === '1', 'badge con la cantidad de cobros');
click($('[data-acc=abonar]')); fa = $('.fondo-modal'); ok(!!fa && $('h2', fa).textContent.includes('Registrar abono'), 'abonar desde Hoy');
poner('#b-monto', '70000', fa); enviar($('form', fa));
ok(await esperar(() => $('.fondo-modal pre')), 'comprobante al saldar'); ok($('.fondo-modal pre').textContent.includes('cancelada en su totalidad'), 'comprobante dice cuenta cancelada');
click($('.fondo-modal [data-cerrar]'));
ok($('#contenido').textContent.includes('No tenés cobros atrasados ni para hoy'), 'cuenta saldada ya no se cobra');

// ---- clientes
click($('#nav [data-vista=clientes]'));
ok($('#lista-clientes').textContent.includes('Ana Pérez') && $('#lista-clientes').textContent.includes('0 cuentas activas'), 'lista de clientes con cuentas activas');
ok(!$('#lista-clientes .clientes-grid') && $$('#lista-clientes .fila-item').length === 1, 'la lista de clientes es una sola columna');
poner('#buscar', 'zzz'); ok($('#lista-clientes').textContent.includes('No hay clientes'), 'buscar sin resultados');
poner('#buscar', 'ana'); ok($('#lista-clientes').textContent.includes('Ana Pérez'), 'buscar por nombre');
click($('[data-acc=ver-cliente]')); ok(!!$('#btn-atras') && !$('#btn-atras').classList.contains('oculto'), 'botón volver visible');
ok($$('.clientes-grid .cliente-card').length >= 1 && $('.cliente-card .cc-saldo'), 'al entrar a un cliente, sus cuentas van en una cuadrícula de dos columnas');
ok($('#contenido').textContent.includes('Pagada'), 'cuenta pagada en la carpeta del cliente');
click($('[data-acc=ver-cuenta]'));
ok($$('.cuenta-cols > div').length === 2 && $$('.cuenta-cols > div')[0].textContent.includes('Estado de cuenta') && $$('.cuenta-cols > div')[1].textContent.includes('Abonos') && $$('.cuenta-cols > div')[1].textContent.includes('Calendario de pagos'), 'la cuenta va en dos columnas: resumen a la izquierda, abonos y calendario a la derecha');
click($('#btn-atras')); ok($('#titulo').textContent === 'Ana Pérez', 'volver de la cuenta al cliente');
click($('[data-acc=ver-cuenta]'));
click($('[data-acc=alternar-cuenta]')); ok($('#contenido').textContent.includes('Cancelada') && $('[data-acc=alternar-cuenta]').textContent === 'Reactivar', 'cancelar cuenta');
click($('[data-acc=alternar-cuenta]'));

// ---- ajustes
click($('#nav [data-vista=ajustes]'));
ok($$('.ajustes-grid > div').length === 2 && $$('.ajustes-grid > div')[0].textContent.includes('Mi negocio') && $$('.ajustes-grid > div')[1].textContent.includes('Respaldo') && $$('.ajustes-grid .tarjeta').length === 4, 'Ajustes en dos columnas con sus cuatro tarjetas');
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

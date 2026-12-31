import fs from 'fs';
import { JSDOM } from 'jsdom';
import { onRequest } from './api.mjs';

// KV ideal en memoria + la API real conectada al "fetch" de la página
const store = new Map();
const KV = { get: async (k) => (store.has(k) ? store.get(k) : null), put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); },
  list: async ({ prefix, limit = 1000 }) => { const ks = [...store.keys()].filter((k) => k.startsWith(prefix)).sort(); return { keys: ks.slice(0, limit).map((name) => ({ name })), list_complete: true }; } };
const env = { CUENTAS_KV: KV, CLAVE_EDICION: 'admin123', PEXELS_API_KEY: 'llave' };
const fetchNode = globalThis.fetch; const busquedas = [];
globalThis.fetch = async (u, o) => { u = String(u); if (u.startsWith('https://api.pexels.com/')) { busquedas.push(decodeURIComponent(u)); return new Response(JSON.stringify({ photos: [1, 2, 3].map((i) => ({ id: i, photographer: 'P', src: { tiny: `https://images.pexels.com/t${i}.jpg`, medium: `https://images.pexels.com/m${i}.jpg` } })) })); } if (u.startsWith('https://images.pexels.com/')) return new Response(new Uint8Array([255, 216, 255, 1]), { headers: { 'content-type': 'image/jpeg' } }); return fetchNode(u, o); };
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
// jsdom no dibuja: se simula la imagen y el lienzo
w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
w.Image = class { constructor() { this.width = 800; this.height = 600; } set src(v) { setTimeout(() => this.onload && this.onload(), 0); } };
w.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, drawImage() {} });
let n = 0; w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,/9j/FOTO' + (++n);
for (const s of ['modo.js', 'logica.js', 'ver-clave.js', 'app.js']) w.eval(fs.readFileSync('public/' + s, 'utf8'));
const $ = (s, r) => (r || w.document).querySelector(s);
const $$ = (s, r) => [...(r || w.document).querySelectorAll(s)];
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const poner = (sel, v, r) => { const el = $(sel, r); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); };
const enviar = (form) => form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };


poner('#r-codigo', invj.codigo); poner('#r-nombre', 'Tienda'); poner('#r-email', 'a@x.com'); poner('#r-clave', 'clave-segura-1'); click($('[data-ir=f-crear]')); enviar($('#f-crear'));
ok(await esperar(() => !$('#app').classList.contains('oculto')), 'entra');
ok(w.__app.S.imagenesActivas === true, 'la app sabe que hay búsqueda de fotos');
const ses = () => ({ authorization: 'Bearer ' + w.localStorage.getItem('cuentas_sesion') });
click($('#nav [data-vista=clientes]')); click($('[data-acc=nuevo-cliente]'));
poner('#k-nombre', 'Ana', $('.fondo-modal')); enviar($('.fondo-modal form'));
await esperar(() => $('#titulo').textContent === 'Ana');
click($('[data-acc=nueva-cuenta]')); let f = $('.fondo-modal');
poner('.a-nom', 'Perfume Dior', f);   // al terminar de escribir busca fotos solo
ok(await esperar(() => $$('.sugerencias button', f).length === 3), 'sugiere 3 fotos al escribir el artículo');
ok(busquedas.length === 1 && busquedas[0].toLowerCase().includes('perfume dior'), 'buscó con el nombre del artículo');
click($$('.sugerencias button', f)[1]);
ok(await esperar(() => $('[data-prev] img', f) && $('[data-prev] img', f).src.includes('FOTO')), 'elegir una sugerencia la baja, la achica y la muestra');
ok($('.a-sug', f).classList.contains('oculto') && !$('.a-quitar', f).classList.contains('oculto'), 'se oculta la tira y aparece Quitar');
poner('.a-nom', 'Perfume Chanel', f); ok(busquedas.length === 1, 'si ya hay foto no vuelve a buscar sola');
poner('#c-total', '60000', f); poner('#c-n', '3', f);
enviar($('form', f));
ok(await esperar(() => $('#titulo').textContent === 'Perfume Chanel'), 'cuenta creada');
ok(await esperar(() => $('#guardado').textContent.includes('Guardado')), 'guardada');
const id = w.__app.S.cuentas[0].articulos[0].id;
ok(await esperar(() => store.has(`u:${w.__app.S.cuenta.uid}:img:${id}`)), 'la foto se guardó en el servidor');
ok(w.__app.S.cuentas[0].tieneImg === true, 'cuenta marcada con foto');
ok(await esperar(() => $('img.foto-grande') && $('img.foto-grande').src.includes('FOTO')), 'la foto grande se ve en la cuenta');
// la foto se carga del servidor al recargar la app
w.__app.S.cuentas[0].tieneImg = true; 
const r = await (await llamar('GET', `/api/img/${id}`, null, ses())).json(); ok(r.data.startsWith('data:image/jpeg;base64,/9j/FOTO'), 'servidor devuelve la foto');
// subir una foto propia
click($('[data-acc=editar-cuenta]')); f = $('.fondo-modal');
const arch = { name: 'x.jpg' };
Object.defineProperty($('.a-file', f), 'files', { value: [arch], configurable: true }); $('.a-file', f).dispatchEvent(new w.Event('change', { bubbles: true }));
ok(await esperar(() => $('[data-prev] img', f) && $('[data-prev] img', f).src.includes('FOTO') && !$('[data-prev] img', f).src.endsWith('FOTO1')), 'subir foto propia la reemplaza');
enviar($('form', f));
ok(await esperar(() => store.get(`u:${w.__app.S.cuenta.uid}:img:${id}`) && store.get(`u:${w.__app.S.cuenta.uid}:img:${id}`) !== r.data), 'la foto nueva reemplaza a la vieja en el servidor');
// quitar
click($('[data-acc=editar-cuenta]')); f = $('.fondo-modal'); click($('.a-quitar', f)); enviar($('form', f));
ok(await esperar(() => !store.has(`u:${w.__app.S.cuenta.uid}:img:${id}`)), 'quitar la foto la borra del servidor');
ok(w.__app.S.cuentas[0].tieneImg === false && !$('img.foto-grande'), 'cuenta sin foto');
// búsqueda manual con botón
click($('[data-acc=editar-cuenta]')); f = $('.fondo-modal'); click($('.a-buscar', f));
ok(await esperar(() => $$('.sugerencias button', f).length === 3), 'botón Buscar imagen muestra sugerencias'); 
// borrar cuenta borra su foto
click($('.fondo-modal [data-cerrar]'));
console.log(`fotos-dom: ${buenas} bien, ${fallas} mal`);
process.exit(fallas ? 1 : 0);

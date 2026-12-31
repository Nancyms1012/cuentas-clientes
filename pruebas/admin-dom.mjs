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



const dom = new JSDOM(fs.readFileSync('public/admin.html', 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, ''), { url: 'https://cuentas.test/admin.html', runScripts: 'outside-only', pretendToBeVisual: true });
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
for (const s of ['modo.js', 'ver-clave.js', 'admin.js']) w.eval(fs.readFileSync('public/' + s, 'utf8'));
const $ = (s, r) => (r || w.document).querySelector(s);
const $$ = (s, r) => [...(r || w.document).querySelectorAll(s)];
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const poner = (sel, v, r) => { const el = $(sel, r); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); };
const enviar = (form) => form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };


const A = { 'x-clave': 'admin123' };
const inv = await (await llamar('POST', '/api/admin/invitaciones', { nota: 'x' }, A)).json();
const reg = await (await llamar('POST', '/api/auth/registro', { codigo: inv.codigo, email: 'ana@x.com', clave: 'clave-segura-1', nombre: 'Ana <i>Tienda</i>' })).json();
w.prompt = () => 'BORRAR';
ok(!$('#a-login').classList.contains('oculto'), 'pide la clave');
poner('#a-clave', 'mala'); enviar($('#a-form')); ok(await esperar(() => $('#a-error').textContent.includes('incorrecta')), 'clave mala');
poner('#a-clave', 'admin123'); enviar($('#a-form')); ok(await esperar(() => !$('#a-app').classList.contains('oculto')), 'clave buena entra');
ok($('#u-lista').textContent.includes('Ana <i>Tienda</i>') && !$('#u-lista i'), 'lista la cuenta (texto escapado)');
click($('#inv-crear')); ok(await esperar(() => /^[A-Z2-9]{8}$/.test($('#inv-nuevo-codigo').textContent)), 'crea código');
ok(await esperar(() => $('#inv-lista').textContent.includes($('#inv-nuevo-codigo').textContent)), 'el código nuevo aparece en la lista');
click($('[data-estado]')); ok(await esperar(() => $('#u-lista').textContent.includes('suspendido')), 'suspender');
const logeo = await llamar('POST', '/api/auth/login', { email: 'ana@x.com', clave: 'clave-segura-1' }); ok(logeo.status === 403, 'suspendida no entra');
click($('[data-borrar]'));
ok(await esperar(() => $('#u-lista').textContent.includes('Todavía no hay cuentas'), 8000), 'borrar cuenta');
console.log(`admin-dom: ${buenas} bien, ${fallas} mal`);
process.exit(fallas ? 1 : 0);

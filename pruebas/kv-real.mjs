// KV que se comporta como el real: 1 escritura/borrado por segundo por clave (429) y listas atrasadas con claves ya borradas.
import { onRequest } from './api.mjs';
const store = new Map(), ultima = new Map(), borradas = new Map();
const ESPERA_LISTA = 2500, LIMITE_MS = 1000;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const toca = (k) => { const t = ultima.get(k); if (t && Date.now() - t < LIMITE_MS) throw new Error('KV PUT failed: 429 Too Many Requests'); ultima.set(k, Date.now()); };
const KV = {
  get: async (k) => (store.has(k) ? store.get(k) : null),
  put: async (k, v) => { toca(k); store.set(k, v); borradas.delete(k); },
  delete: async (k) => { if (!store.has(k)) return; toca(k); store.delete(k); borradas.set(k, Date.now()); },
  list: async ({ prefix, limit = 1000 }) => { const ks = new Set([...store.keys()].filter((k) => k.startsWith(prefix))); for (const [k, t] of borradas) if (k.startsWith(prefix) && Date.now() - t < ESPERA_LISTA) ks.add(k); const arr = [...ks].sort(); return { keys: arr.slice(0, limit).map((name) => ({ name })), list_complete: arr.length <= limit, cursor: 'x' }; },
};
const env = { CUENTAS_KV: KV, CLAVE_EDICION: 'admin123' };
const call = async (m, p, b, h = {}) => { if (b) h['content-type'] = 'application/json'; const url = new URL('https://c.test' + p); const r = await onRequest({ request: new Request(url, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }), env, params: { path: url.pathname.slice(5).split('/').filter(Boolean) } }); return [r.status, await r.json()]; };
const A = { 'x-clave': 'admin123' }; const S = (t) => ({ authorization: 'Bearer ' + t });
let mal = 0, bien = 0; const ok = (c, m) => { if (c) bien++; else { mal++; console.log('FALLA', m); } };
const F = 'data:image/jpeg;base64,/9j/AAAA';
const [, inv] = await call('POST', '/api/admin/invitaciones', {}, A); await dormir(1100);
const [, reg] = await call('POST', '/api/auth/registro', { codigo: inv.codigo, email: 'k@x.com', clave: 'clave-segura-1', nombre: 'Kiki' });
if (!reg.cuenta) { console.log(reg); process.exit(1); }
const ses = reg.sesion, uid = reg.cuenta.uid;
const mk = (n) => ({ id: 'cuenta-00000' + n, clienteId: 'cliente-000001', articulo: 'A' + n, frecuencia: 'semanal', primerPago: '2027-01-01', total: 1000, cuota: 500, abonos: [], tieneImg: true });
const doc = (rev, n) => ({ rev, config: {}, clientes: [{ id: 'cliente-000001', nombre: 'K' }], cuentas: Array.from({ length: n }, (_, i) => mk(i + 1)) });
// dos guardados seguidos (menos de 1 s): los dos funcionan
let [s1] = await call('PUT', '/api/datos', doc(0, 3), S(ses)); let [s2] = await call('PUT', '/api/datos', doc(1, 3), S(ses));
ok(s1 === 200 && s2 === 200, 'dos guardados seguidos de los datos (el segundo espera y reintenta)');
// dos fotos seguidas de la misma cuenta
[s1] = await call('PUT', '/api/img/cuenta-000001', { data: F }, S(ses)); [s2] = await call('PUT', '/api/img/cuenta-000001', { data: F + 'B' }, S(ses));
ok(s1 === 200 && s2 === 200, 'dos fotos seguidas de la misma cuenta');
await call('PUT', '/api/img/cuenta-000002', { data: F }, S(ses)); await call('PUT', '/api/img/cuenta-000003', { data: F }, S(ses));
// quitar una cuenta justo después de guardar: su foto se borra sin romper
await dormir(1100);
let [s3] = await call('PUT', '/api/datos', doc(2, 2), S(ses)); ok(s3 === 200, 'guardar quitando una cuenta');
ok(!store.has(`u:${uid}:img:cuenta-000003`), 'la foto de la cuenta quitada se borró');
// borrar la cuenta entera con listas atrasadas
await dormir(1100);
let j, v = 0; do { if (v++) await dormir(1500); [, j] = await call('POST', `/api/admin/usuarios/${uid}/borrar`, { confirmar: 'BORRAR' }, A); if (j.error) break; } while (j.pendiente && v < 30);
ok(!j.error && !j.pendiente, 'borrar cuenta termina con el KV real simulado (' + v + ' tandas)');
await dormir(2600);
ok(![...store.keys()].some((k) => k.startsWith('u:' + uid) || k === 'user:' + uid || k === 'email:k@x.com'), 'no queda nada de la cuenta');
console.log(`kv-real: ${bien} bien, ${mal} mal`); process.exit(mal ? 1 : 0);

import { onRequest, recordatorios, correoCobros } from './api.mjs';
const store = new Map();
const vivo = (k) => { const e = store.get(k); if (!e) return null; if (e.exp && e.exp * 1000 < Date.now()) { store.delete(k); return null; } return e; };
const KV = {
  get: async (k) => { const e = vivo(k); return e ? e.v : null; },
  put: async (k, v, o) => { store.set(k, { v, exp: o && o.expiration ? o.expiration : (o && o.expirationTtl ? Math.floor(Date.now() / 1000) + o.expirationTtl : null) }); },
  delete: async (k) => { store.delete(k); },
  list: async ({ prefix, limit = 1000 }) => { const ks = [...store.keys()].filter((k) => k.startsWith(prefix) && vivo(k)).sort(); return { keys: ks.slice(0, limit).map((name) => ({ name })), list_complete: ks.length <= limit, cursor: 'x' }; },
};
const env = { CUENTAS_KV: KV, CLAVE_EDICION: 'admin123' };
const call = async (m, p, b, h = {}) => {
  if (b) h['content-type'] = 'application/json';
  const url = new URL('https://cuentas.test' + p);
  const r = await onRequest({ request: new Request(url, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }), env, params: { path: url.pathname.slice(5).split('/').filter(Boolean) } });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return [r.status, j, r];
};
const A = { 'x-clave': 'admin123' }; const S = (t) => ({ authorization: 'Bearer ' + t });
let fallas = 0, buenas = 0;
const ok = (c, m) => { if (c) buenas++; else { fallas++; console.log('FALLA', m); } };
const hoy = (n = 0) => new Date(Date.now() - 6 * 3600000 + n * 86400000).toISOString().slice(0, 10);
const IMG = 'data:image/jpeg;base64,/9j/AAAA';

// ---- administración e invitaciones
let [s, j] = await call('GET', '/api/admin/estado', null, { 'x-clave': 'mala' }); ok(s === 401, 'admin: clave mala');
[s, j] = await call('POST', '/api/admin/invitaciones', { nota: 'Laura' }, A); const inv1 = j.codigo; ok(s === 200 && /^[A-Z2-9]{8}$/.test(inv1), 'código de invitación');
[, j] = await call('POST', '/api/admin/invitaciones', { nota: 'Rosa' }, A); const inv2 = j.codigo;

// ---- registro
const reg = { codigo: inv1, email: ' Laura@Correo.com ', clave: 'clave-segura', nombre: 'Tienda Laura' };
[s] = await call('POST', '/api/auth/registro', { ...reg, codigo: 'ZZZZZZZZ' }); ok(s === 400, 'código inexistente');
[s] = await call('POST', '/api/auth/registro', { ...reg, clave: 'corta' }); ok(s === 400, 'contraseña corta');
[s] = await call('POST', '/api/auth/registro', { ...reg, email: 'malo' }); ok(s === 400, 'correo inválido');
[s, j] = await call('POST', '/api/auth/registro', reg); ok(s === 200 && j.cuenta.email === 'laura@correo.com', 'registro con correo normalizado');
const ses1 = j.sesion, uid1 = j.cuenta.uid;
ok(!JSON.stringify(j).includes('hash') && !JSON.stringify(j).includes('salt'), 'no devuelve hash');
ok(store.get('user:' + uid1).v.includes('"hash"') && !store.get('user:' + uid1).v.includes('clave-segura'), 'contraseña guardada como hash');
[s] = await call('POST', '/api/auth/registro', { ...reg, email: 'otra@x.com' }); ok(s === 400, 'la invitación sirve una sola vez');
[s] = await call('POST', '/api/auth/registro', { ...reg, codigo: inv2 }); ok(s === 409, 'correo repetido');
[s, j] = await call('POST', '/api/auth/registro', { codigo: inv2, email: 'rosa@x.com', clave: 'rosa-clave-1', nombre: 'Rosa' }); ok(s === 200, 'segunda cuenta');
const ses2 = j.sesion;

// ---- entrada
[s] = await call('POST', '/api/auth/login', { email: 'laura@correo.com', clave: 'mala-mala' }); ok(s === 401, 'login malo');
[s, j] = await call('POST', '/api/auth/login', { email: 'LAURA@correo.com', clave: 'clave-segura' }); ok(s === 200 && /^[a-f0-9]{48}$/.test(j.sesion), 'login bueno');
for (let i = 0; i < 10; i++) await call('POST', '/api/auth/login', { email: 'rosa@x.com', clave: 'x' });
[s] = await call('POST', '/api/auth/login', { email: 'rosa@x.com', clave: 'rosa-clave-1' }); ok(s === 429, 'bloqueo tras 10 intentos');
store.delete('intentos:e:rosa@x.com');
[s] = await call('GET', '/api/datos'); ok(s === 401, 'sin sesión 401');
[s] = await call('GET', '/api/datos', null, { authorization: 'Bearer ' + 'f'.repeat(48) }); ok(s === 401, 'sesión falsa 401');

// ---- datos
[s, j] = await call('GET', '/api/datos', null, S(ses1)); ok(s === 200 && j.vacio && j.rev === 0 && j.correoActivo === false && j.imagenesActivas === false, 'datos vacíos al empezar');
const cuenta1 = { id: 'cuenta-0000001', clienteId: 'cliente-000001', articulo: 'Olla <b>grande</b>', detalle: 'Acero', frecuencia: 'semanal', primerPago: hoy(-14), total: 60000, cuota: 20000, estado: 'activa', tieneImg: false, creada: 1, abonos: [] };
const base = { rev: 0, config: { negocio: 'Tienda Laura', prefijo: '506', recordatorio: { activo: true, hora: '07:30' } }, clientes: [{ id: 'cliente-000001', nombre: 'Ana Pérez', telefono: '8888-1234', notas: '' }], cuentas: [cuenta1] };
[s, j] = await call('PUT', '/api/datos', base, S(ses1)); ok(s === 200 && j.rev === 1, 'guardar datos');
[s, j] = await call('PUT', '/api/datos', base, S(ses1)); ok(s === 409, 'revisión vieja: 409');
[s, j] = await call('GET', '/api/datos', null, S(ses1)); ok(j.cuentas.length === 1 && j.clientes[0].nombre === 'Ana Pérez' && j.rev === 1, 'leer datos');
const malos = [
  ['cuenta sin cliente', (d) => { d.cuentas[0].clienteId = 'cliente-nada00'; }],
  ['monto 0', (d) => { d.cuentas[0].total = 0; }],
  ['monto negativo', (d) => { d.cuentas[0].cuota = -5; }],
  ['monto texto', (d) => { d.cuentas[0].total = 'mucho'; }],
  ['frecuencia rara', (d) => { d.cuentas[0].frecuencia = 'diaria'; }],
  ['fecha mala', (d) => { d.cuentas[0].primerPago = '2027-02-31'; }],
  ['abono sin monto', (d) => { d.cuentas[0].abonos = [{ id: 'abono-0000001', nro: 1, fecha: hoy(), monto: 0 }]; }],
  ['id repetido', (d) => { d.clientes.push({ id: 'cliente-000001', nombre: 'Otra' }); }],
  ['id con símbolos', (d) => { d.clientes[0].id = '../../etc/x'; }],
];
for (const [n, f] of malos) { const d = JSON.parse(JSON.stringify(base)); d.rev = 1; f(d); [s] = await call('PUT', '/api/datos', d, S(ses1)); ok(s === 400, 'rechaza: ' + n); }
// limpia campos desconocidos y recorta textos
const sucio = JSON.parse(JSON.stringify(base)); sucio.rev = 1; sucio.cuentas[0].extra = 'x'; sucio.cuentas[0].articulo = 'A'.repeat(500); sucio.config.prefijo = '+50x6';
sucio.cuentas[0].abonos = [{ id: 'abono-0000001', nro: 1, fecha: hoy(-10), monto: 20000.456, nota: 'pago', otro: 1 }];
[s, j] = await call('PUT', '/api/datos', sucio, S(ses1)); ok(s === 200, 'guardar con abono');
[, j] = await call('GET', '/api/datos', null, S(ses1));
ok(j.cuentas[0].extra === undefined && j.cuentas[0].articulo.length === 120 && j.config.prefijo === '506' && j.cuentas[0].abonos[0].monto === 20000.46 && j.cuentas[0].abonos[0].otro === undefined, 'datos normalizados');
let rev = j.rev;

// ---- fotos
[s] = await call('PUT', '/api/img/cuenta-0000001', { data: 'http://x' }, S(ses1)); ok(s === 400, 'foto inválida');
[s] = await call('PUT', '/api/img/cuenta-0000001', { data: 'data:image/jpeg;base64,' + 'A'.repeat(300000) }, S(ses1)); ok(s === 400, 'foto muy pesada');
[s] = await call('PUT', '/api/img/cuenta-9999999', { data: IMG }, S(ses1)); ok(s === 404, 'foto de cuenta que no existe');
[s] = await call('PUT', '/api/img/cuenta-0000001', { data: IMG }, S(ses1)); ok(s === 200, 'guardar foto');
[s, j] = await call('GET', '/api/img/cuenta-0000001', null, S(ses1)); ok(s === 200 && j.data === IMG, 'leer foto');
[s] = await call('GET', '/api/img/cuenta-0000001', null, S(ses2)); ok(s === 404, 'otra vendedora no ve la foto');
[s] = await call('GET', '/api/img/cuenta-0000001'); ok(s === 401, 'foto sin sesión');

// ---- aislamiento
[s, j] = await call('GET', '/api/datos', null, S(ses2)); ok(j.vacio && !j.cuentas, 'Rosa no ve nada de Laura');
[s, j] = await call('PUT', '/api/datos', { rev: 0, config: {}, clientes: [], cuentas: [] }, S(ses2)); ok(s === 200, 'Rosa guarda lo suyo');
[, j] = await call('GET', '/api/datos', null, S(ses1)); ok(j.cuentas.length === 1, 'lo de Laura sigue igual');

// ---- borrar cuenta: se borra su foto
const sin = JSON.parse(JSON.stringify(j)); sin.cuentas = []; delete sin.correoActivo; delete sin.imagenesActivas; delete sin.cuenta;
[s, j] = await call('PUT', '/api/datos', sin, S(ses1)); ok(s === 200, 'guardar sin la cuenta');
ok(!store.has(`u:${uid1}:img:cuenta-0000001`), 'la foto de una cuenta eliminada se borra');
// volver a poner la cuenta para lo que sigue
[, j] = await call('GET', '/api/datos', null, S(ses1));
const con = { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: [cuenta1] };
[s, j] = await call('PUT', '/api/datos', con, S(ses1)); ok(s === 200, 'cuenta repuesta');

// ---- días fijos del mes (15 y 30)
{
  [, j] = await call('GET', '/api/datos', null, S(ses1));
  const fija = { ...cuenta1, id: 'cuenta-0000008', frecuencia: 'dias', diasMes: ['30', 15, 15, 40], primerPago: '2027-01-10', abonos: [] };
  const base2 = { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: [...j.cuentas, fija] };
  [s] = await call('PUT', '/api/datos', base2, S(ses1)); ok(s === 200, 'guardar cuenta con días fijos');
  [, j] = await call('GET', '/api/datos', null, S(ses1));
  ok(JSON.stringify(j.cuentas.find((c) => c.id === 'cuenta-0000008').diasMes) === '[15,30]', 'días fijos normalizados (15 y 30)');
  const sinDias = { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas.map((c) => (c.id === 'cuenta-0000008' ? { ...c, diasMes: [] } : c)) };
  [s] = await call('PUT', '/api/datos', sinDias, S(ses1)); ok(s === 400, 'días fijos sin días se rechaza');
  const otra = { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas.map((c) => (c.id === 'cuenta-0000008' ? { ...c, frecuencia: 'semanal', diasMes: [15] } : c)) };
  [s] = await call('PUT', '/api/datos', otra, S(ses1)); ok(s === 200, 'cambiar a semanal descarta los días');
  [, j] = await call('GET', '/api/datos', null, S(ses1)); ok(j.cuentas.find((c) => c.id === 'cuenta-0000008').diasMes.length === 0, 'semanal no guarda días');
  [s] = await call('PUT', '/api/datos', { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas.filter((c) => c.id !== 'cuenta-0000008') }, S(ses1)); ok(s === 200, 'limpiar cuenta de días fijos');
}

// ---- formas de pago: semanal con día, quincenal 15 y 30, mensual con día, contado
{
  [, j] = await call('GET', '/api/datos', null, S(ses1));
  const nueva = (id, extra) => ({ ...cuenta1, id, abonos: [], ...extra });
  const casos = [
    nueva('cuenta-pago-sem1', { frecuencia: 'semanal', diaSemana: 5 }),
    nueva('cuenta-pago-sem2', { frecuencia: 'semanal', diaSemana: 9, diasMes: [15] }),
    nueva('cuenta-pago-qui1', { frecuencia: 'quincenal', diasMes: ['30', 15, 1] }),
    nueva('cuenta-pago-men1', { frecuencia: 'mensual', diasMes: [20, 5] }),
    nueva('cuenta-pago-con1', { frecuencia: 'contado', total: 85000, cuota: 1 }),
  ];
  [s] = await call('PUT', '/api/datos', { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: [...j.cuentas, ...casos] }, S(ses1)); ok(s === 200, 'guardar cuentas con las cuatro formas de pago');
  [, j] = await call('GET', '/api/datos', null, S(ses1));
  const g = (id) => j.cuentas.find((c) => c.id === id);
  ok(g('cuenta-pago-sem1').diaSemana === 5 && g('cuenta-pago-sem2').diaSemana === null && g('cuenta-pago-sem2').diasMes.length === 0, 'semanal: guarda el día de la semana y descarta valores inválidos');
  ok(JSON.stringify(g('cuenta-pago-qui1').diasMes) === '[1,15]', 'quincenal: máximo dos días');
  ok(JSON.stringify(g('cuenta-pago-men1').diasMes) === '[5]', 'mensual: un solo día');
  ok(g('cuenta-pago-con1').cuota === 85000 && g('cuenta-pago-con1').frecuencia === 'contado', 'contado: el pago es el total');
  [s] = await call('PUT', '/api/datos', { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas.filter((c) => !c.id.startsWith('cuenta-pago-')) }, S(ses1)); ok(s === 200, 'limpiar cuentas de formas de pago');
}

// ---- varios artículos en una cuenta
{
  [, j] = await call('GET', '/api/datos', null, S(ses1));
  const dos = { ...cuenta1, id: 'cuenta-0000009', articulos: [
    { id: 'art-perfume-01', nombre: 'Perfume Dior', cantidad: 1, precio: 45000, tieneImg: true },
    { id: 'art-perfume-02', nombre: 'Perfume Chanel', cantidad: 2, precio: 0, tieneImg: false }], abonos: [] };
  delete dos.articulo;
  const con2 = { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: [...j.cuentas, dos] };
  [s] = await call('PUT', '/api/datos', con2, S(ses1)); ok(s === 200, 'guardar cuenta con dos artículos');
  [, j] = await call('GET', '/api/datos', null, S(ses1));
  const g = j.cuentas.find((c) => c.id === 'cuenta-0000009');
  ok(g.articulos.length === 2 && g.articulo === 'Perfume Dior, Perfume Chanel ×2' && g.tieneImg === true, 'el servidor calcula el título de la cuenta');
  [s] = await call('PUT', '/api/img/art-perfume-01', { data: IMG }, S(ses1)); ok(s === 200, 'foto por artículo');
  [s] = await call('PUT', '/api/img/art-perfume-02', { data: IMG }, S(ses1)); ok(s === 200, 'foto del segundo artículo');
  [s] = await call('PUT', '/api/img/art-noexiste-1', { data: IMG }, S(ses1)); ok(s === 404, 'foto de un artículo que no existe');
  [s] = await call('GET', '/api/img/art-perfume-01', null, S(ses2)); ok(s === 404, 'otra vendedora no ve la foto del artículo');
  const repetido = JSON.parse(JSON.stringify({ rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas }));
  repetido.cuentas.find((c) => c.id === 'cuenta-0000009').articulos[1].id = 'art-perfume-01';
  [s] = await call('PUT', '/api/datos', repetido, S(ses1)); ok(s === 400, 'artículos con id repetido se rechazan');
  const mucho = JSON.parse(JSON.stringify({ rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas }));
  mucho.cuentas.find((c) => c.id === 'cuenta-0000009').articulos = Array.from({ length: 21 }, (_, i) => ({ id: 'art-mucho-' + String(i).padStart(2, '0'), nombre: 'x', cantidad: 1 }));
  [s] = await call('PUT', '/api/datos', mucho, S(ses1)); ok(s === 400, 'máximo 20 artículos');
  const sinNombre = JSON.parse(JSON.stringify({ rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas }));
  sinNombre.cuentas.find((c) => c.id === 'cuenta-0000009').articulos[1] = { id: 'art-perfume-02', nombre: '  ', cantidad: 'x' };
  [s] = await call('PUT', '/api/datos', sinNombre, S(ses1)); ok(s === 200, 'nombre vacío y cantidad rara se normalizan');
  [, j] = await call('GET', '/api/datos', null, S(ses1));
  const a2 = j.cuentas.find((c) => c.id === 'cuenta-0000009').articulos[1]; ok(a2.nombre === 'Artículo' && a2.cantidad === 1, 'valores normalizados');
  // quitar un artículo borra su foto
  const sin1 = { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas.map((c) => (c.id === 'cuenta-0000009' ? { ...c, articulos: [c.articulos[1]] } : c)) };
  [s] = await call('PUT', '/api/datos', sin1, S(ses1)); ok(s === 200, 'quitar un artículo');
  ok(!store.has(`u:${uid1}:img:art-perfume-01`) && store.has(`u:${uid1}:img:art-perfume-02`), 'la foto del artículo quitado se borra y la otra queda');
  // volver al estado anterior para el resto de las pruebas
  [, j] = await call('GET', '/api/datos', null, S(ses1));
  [s] = await call('PUT', '/api/datos', { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas.filter((c) => c.id !== 'cuenta-0000009') }, S(ses1)); ok(s === 200, 'limpiar cuenta de prueba');
  ok(!store.has(`u:${uid1}:img:art-perfume-02`), 'al borrar la cuenta se borran las fotos de sus artículos');
}

// ---- Pexels
[s, j] = await call('GET', '/api/imagenes?q=olla', null, S(ses1)); ok(s === 200 && j.activo === false, 'sin llave de Pexels: desactivado');
[s] = await call('POST', '/api/imagen-remota', { url: 'https://evil.com/x.jpg' }, S(ses1)); ok(s === 400, 'imagen-remota solo Pixabay/Pexels');
[s] = await call('POST', '/api/imagen-remota', { url: 'http://images.pexels.com/x.jpg' }, S(ses1)); ok(s === 400, 'imagen-remota exige https');
env.PEXELS_API_KEY = 'llave-falsa';
const fetchReal = globalThis.fetch; let ultimo;
globalThis.fetch = async (u, o) => {
  ultimo = { u: String(u), o };
  if (String(u).startsWith('https://api.pexels.com/')) return new Response(JSON.stringify({ photos: [{ id: 1, photographer: 'Pepe', src: { tiny: 'https://images.pexels.com/t.jpg', medium: 'https://images.pexels.com/m.jpg' } }, { id: 2, src: {} }] }), { status: 200 });
  if (String(u).startsWith('https://images.pexels.com/')) return new Response(new Uint8Array([255, 216, 255, 1, 2]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
  return new Response('{}', { status: 200 });
};
[s, j] = await call('GET', '/api/imagenes?q=' + encodeURIComponent('olla de presión'), null, S(ses1));
ok(s === 200 && j.activo && j.fotos.length === 1 && j.fotos[0].url.endsWith('m.jpg'), 'busca fotos en Pexels');
ok(ultimo.u.includes('locale=es-ES') && ultimo.u.includes(encodeURIComponent('olla de presión')) && ultimo.o.headers.authorization === 'llave-falsa', 'consulta con idioma, texto escapado y llave');
let r; [s, , r] = await call('POST', '/api/imagen-remota', { url: 'https://images.pexels.com/m.jpg' }, S(ses1)); ok(s === 200 && r.headers.get('content-type') === 'image/jpeg', 'baja la foto elegida');
[s] = await call('GET', '/api/imagenes?q=a', null, S(ses1)); ok(s === 200, 'texto corto no busca');
[s] = await call('GET', '/api/imagenes?q=olla', null); ok(s === 401, 'buscar exige sesión');
[, j] = await call('GET', '/api/cuenta', null, S(ses1)); ok(j.imagenesActivas === true, 'cuenta informa que hay búsqueda de fotos');
delete env.PEXELS_API_KEY; env.PIXABAY_API_KEY = 'pix-falsa';
globalThis.fetch = async (u, o) => {
  ultimo = { u: String(u), o };
  if (String(u).startsWith('https://pixabay.com/api/')) return new Response(JSON.stringify({ hits: [{ id: 9, user: 'Ana', previewURL: 'https://cdn.pixabay.com/p.jpg', webformatURL: 'https://pixabay.com/get/abc_640.jpg' }, { id: 10 }] }));
  if (String(u).startsWith('https://pixabay.com/get/')) return new Response(new Uint8Array([255, 216, 255, 1]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
  return new Response('{}');
};
[s, j] = await call('GET', '/api/imagenes?q=' + encodeURIComponent('olla'), null, S(ses1));
ok(s === 200 && j.fuente === 'Pixabay' && j.fotos.length === 1 && j.fotos[0].url.includes('_640') && ultimo.u.includes('lang=es') && ultimo.u.includes('key=pix-falsa'), 'Pixabay: busca en español y filtra resultados incompletos');
[s] = await call('POST', '/api/imagen-remota', { url: 'https://pixabay.com/get/abc_640.jpg' }, S(ses1)); ok(s === 200, 'Pixabay: baja la foto elegida');
[s] = await call('POST', '/api/imagen-remota', { url: 'https://cdn.pixabay.com.evil.com/x.jpg' }, S(ses1)); ok(s === 400, 'no acepta dominios parecidos');
[, j] = await call('GET', '/api/cuenta', null, S(ses1)); ok(j.imagenesActivas === true, 'Pixabay activa la búsqueda');
delete env.PIXABAY_API_KEY;
globalThis.fetch = fetchReal;

// ---- cambiar contraseña y correo
[s] = await call('POST', '/api/cuenta/clave', { actual: 'no-es', nueva: 'nueva-clave-1' }, S(ses1)); ok(s === 400, 'cambiar clave: actual mala');
[s] = await call('POST', '/api/cuenta/clave', { actual: 'clave-segura', nueva: 'corta' }, S(ses1)); ok(s === 400, 'cambiar clave: nueva corta');
[s] = await call('POST', '/api/cuenta/clave', { actual: 'clave-segura', nueva: 'nueva-clave-1' }, S(ses1)); ok(s === 200, 'cambiar clave');
[s] = await call('POST', '/api/auth/login', { email: 'laura@correo.com', clave: 'clave-segura' }); ok(s === 401, 'la clave vieja ya no sirve');
[s] = await call('POST', '/api/cuenta/correo', { clave: 'nueva-clave-1', email: 'rosa@x.com' }, S(ses1)); ok(s === 409, 'cambiar correo: ocupado');
[s] = await call('POST', '/api/cuenta/correo', { clave: 'mala', email: 'laura2@x.com' }, S(ses1)); ok(s === 400, 'cambiar correo: clave mala');
[s, j] = await call('POST', '/api/cuenta/correo', { clave: 'nueva-clave-1', email: 'Laura2@x.com' }, S(ses1)); ok(s === 200 && j.email === 'laura2@x.com', 'cambiar correo');
[s] = await call('POST', '/api/auth/login', { email: 'laura2@x.com', clave: 'nueva-clave-1' }); ok(s === 200, 'entra con el correo nuevo');
[s] = await call('POST', '/api/auth/login', { email: 'laura@correo.com', clave: 'nueva-clave-1' }); ok(s === 401, 'el correo viejo ya no entra');
[s, j] = await call('POST', '/api/auth/registro', { codigo: (await call('POST', '/api/admin/invitaciones', {}, A))[1].codigo, email: 'laura@correo.com', clave: 'otra-clave-12', nombre: 'Nueva' }); ok(s === 200, 'el correo viejo queda libre');

// ---- recuperar contraseña
[s, j] = await call('POST', '/api/auth/olvido', { email: 'rosa@x.com' }); ok(s === 200 && j.sinCorreo, 'olvido sin Resend: avisa');
[s, j] = await call('POST', `/api/admin/usuarios/${uid1}/reset`, {}, A); ok(s === 200 && /\?reset=[a-f0-9]{48}$/.test(j.enlace), 'admin genera enlace');
const tokReset = j.enlace.split('=')[1];
[s] = await call('POST', '/api/auth/restablecer', { token: tokReset, clave: 'corta' }); ok(s === 400, 'restablecer: clave corta');
[s, j] = await call('POST', '/api/auth/restablecer', { token: tokReset, clave: 'tercera-clave-1' }); ok(s === 200 && j.sesion, 'restablecer');
[s] = await call('POST', '/api/auth/restablecer', { token: tokReset, clave: 'cuarta-clave-12' }); ok(s === 400, 'el enlace sirve una vez');

// ---- suspender
[s] = await call('POST', `/api/admin/usuarios/${uid1}/estado`, { estado: 'suspendido' }, A); ok(s === 200, 'suspender');
[s] = await call('GET', '/api/datos', null, S(ses1)); ok(s === 401, 'suspendida: su sesión deja de servir');
[s] = await call('POST', '/api/auth/login', { email: 'laura2@x.com', clave: 'tercera-clave-1' }); ok(s === 403, 'suspendida: no entra');
await call('POST', `/api/admin/usuarios/${uid1}/estado`, { estado: 'activo' }, A);

// ---- correo de cobros
const hoyS = hoy(0);
const datos = { config: { negocio: 'Tienda <Laura>', recordatorio: { activo: true, hora: '07:30' } }, clientes: [{ id: 'cliente-000001', nombre: 'Ana <script>' }], cuentas: [{ ...cuenta1, articulo: 'Olla <b>' }] };
let c = correoCobros({ nombre: 'Laura' }, datos, hoyS, 'https://x.test');
ok(c.n === 1 && c.total === 60000, 'correo: calcula total (2 atrasados + hoy)');
ok(!c.html.includes('<script>') && !c.html.includes('<b>Olla') && c.html.includes('Ana &lt;script&gt;'), 'correo: texto escapado');
ok(c.html.includes('Total que corresponde cobrar') && c.asunto.startsWith('Cobros de hoy'), 'correo: asunto y total');
const proxDatos = { config: {}, clientes: [{ id: 'cliente-000001', nombre: 'Ana' }], cuentas: [{ ...cuenta1, frecuencia: 'semanal', primerPago: hoy(3), total: 40000, cuota: 20000, articulo: 'Perfume' }] };
c = correoCobros({ nombre: 'L' }, proxDatos, hoyS, '');
ok(c.n === 0 && c.html.includes('Próximos 7 días') && c.html.includes('Ana') && c.html.includes('Perfume'), 'correo: lista los próximos pagos de la semana por fecha');
c = correoCobros({ nombre: 'L' }, { config: {}, clientes: [], cuentas: [] }, hoyS, '', true);
ok(c.n === 0 && c.asunto.startsWith('Prueba:'), 'correo de prueba sin cobros');

// ---- recordatorios (cron)
const enviados = [];
globalThis.fetch = async (u, o) => { if (String(u).includes('resend')) { enviados.push(JSON.parse(o.body)); return new Response('{}', { status: 200 }); } return new Response('{}'); };
const cr = (h, m, dia = 0) => { const [y, mo, d] = hoy(dia).split('-').map(Number); return Date.UTC(y, mo - 1, d, h + 6, m); }; // hora CR → ms
let res = await recordatorios(env, cr(8, 0)); ok(res.sinCorreo === true && !enviados.length, 'cron sin RESEND_API_KEY no manda nada');
env.RESEND_API_KEY = 'rk';
// Laura tiene la cuenta con 3 pagos semanales de ₡20.000, empezó hace 14 días (vencidos: -14 y -7; hoy: 0) y 1 abono de 20.000
[, j] = await call('POST', '/api/auth/login', { email: 'laura2@x.com', clave: 'tercera-clave-1' }); const ses1b = j.sesion;
[, j] = await call('GET', '/api/datos', null, S(ses1b));
const conAbono = { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: [{ ...cuenta1, abonos: [{ id: 'abono-0000001', nro: 1, fecha: hoy(-13), monto: 20000 }] }] };
[s] = await call('PUT', '/api/datos', conAbono, S(ses1b)); ok(s === 200, 'datos para el cron');
res = await recordatorios(env, cr(7, 0)); ok(!enviados.length, 'cron: antes de la hora no manda');
res = await recordatorios(env, cr(7, 30));
const aLaura = enviados.filter((x) => x.to[0] === 'laura2@x.com');
ok(res.enviados === 1 && aLaura.length === 1, 'cron: manda el resumen a la hora configurada');
ok(aLaura[0].subject.includes('₡40') && aLaura[0].html.includes('Atrasado') && aLaura[0].html.includes('De hoy'), 'cron: total que corresponde (atrasado + hoy)');
res = await recordatorios(env, cr(9, 0)); ok(res.enviados === 0 && enviados.length === 1, 'cron: no repite el mismo día');
res = await recordatorios(env, cr(9, 0, 1)); ok(res.enviados === 1, 'cron: al día siguiente vuelve a avisar (sigue atrasada)');
enviados.length = 0;
// apagar el recordatorio
[, j] = await call('GET', '/api/datos', null, S(ses1b));
j.config.recordatorio.activo = false; await call('PUT', '/api/datos', { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: j.cuentas }, S(ses1b));
res = await recordatorios(env, cr(9, 0, 2)); ok(res.enviados === 0, 'cron: respeta el recordatorio apagado');
[, j] = await call('GET', '/api/datos', null, S(ses1b));
j.config.recordatorio.activo = true; await call('PUT', '/api/datos', { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: [] }, S(ses1b));
res = await recordatorios(env, cr(9, 0, 3)); ok(res.enviados === 0, 'cron: sin cuentas no manda');
// prueba manual
[, j] = await call('GET', '/api/datos', null, S(ses1b));
await call('PUT', '/api/datos', { rev: j.rev, config: j.config, clientes: j.clientes, cuentas: [cuenta1] }, S(ses1b));
enviados.length = 0;
[s, j] = await call('POST', '/api/cuenta/recordatorio-prueba', {}, S(ses1b)); ok(s === 200 && enviados.length === 1 && enviados[0].subject.startsWith('Prueba:'), 'botón de prueba del correo');
delete env.RESEND_API_KEY;
[s] = await call('POST', '/api/cuenta/recordatorio-prueba', {}, S(ses1b)); ok(s === 409, 'prueba sin Resend: explica');
globalThis.fetch = fetchReal;

// ---- borrar cuenta por tandas
[s, j] = await call('POST', `/api/admin/usuarios/${uid1}/borrar`, { confirmar: 'x' }, A); ok(s === 400, 'borrar pide confirmación');
let vueltas = 0; do { [s, j] = await call('POST', `/api/admin/usuarios/${uid1}/borrar`, { confirmar: 'BORRAR' }, A); vueltas++; } while (j.pendiente && vueltas < 10);
ok(s === 200 && !j.pendiente, 'borrar cuenta termina');
ok(![...store.keys()].some((k) => k.startsWith('u:' + uid1) || k === 'user:' + uid1 || k === 'email:laura2@x.com'), 'no queda nada de la cuenta borrada');
[, j] = await call('GET', '/api/admin/estado', null, A); ok(j.usuarios.length === 2 && !j.usuarios.some((u) => u.uid === uid1), 'admin: lista sin la cuenta borrada');
[s] = await call('POST', '/api/admin/invitaciones', null, { 'x-clave': 'mala' }); ok(s === 401, 'admin protegida');

console.log(`cuentas: ${buenas} bien, ${fallas} mal`);
process.exit(fallas ? 1 : 0);

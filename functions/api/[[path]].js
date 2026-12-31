// API de Cuentas de Clientes (Cloudflare Worker + Workers KV), VARIAS CUENTAS de vendedoras.
// Binding KV: CUENTAS_KV · Secreto: CLAVE_EDICION (clave de la administradora)
// Opcionales: RESEND_API_KEY (correos), CORREO_REMITENTE, PIXABAY_API_KEY o PEXELS_API_KEY (buscar fotos de artículos).
//
// Datos de cada vendedora bajo el prefijo  u:<uid>:  →  datos (clientes, cuentas y abonos), img:<id del artículo>, rec:d:<fecha>
// Índices globales: user:<uid>, email:<correo>, ses:<token>, inv:<código>, reset:<token>, intentos:<x>, origen
//
// Sin sesión: POST /api/auth/registro | login | olvido | restablecer
// Con sesión (Authorization: Bearer <sesión>): POST /api/auth/salir, GET /api/cuenta, POST /api/cuenta/correo | clave |
//   recordatorio-prueba, GET|PUT /api/datos, GET|PUT|DELETE /api/img/:idArticulo, GET /api/imagenes?q=, POST /api/imagen-remota
// Administradora (x-clave: CLAVE_EDICION): /api/admin/...
import Logica from '../../public/logica.js';

const RE_UID = /^[a-f0-9]{16}$/;
const RE_ID = /^[a-z0-9][a-z0-9-]{5,39}$/;
const RE_EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const SESION_DIAS = 60;
const PBKDF2_ITER = 100000; // máximo que permite Workers
const MAX_CLIENTES = 1000, MAX_CUENTAS = 3000, MAX_ABONOS = 600, MAX_ARTICULOS = 20;
const MAX_IMG_CHARS = 200000; // ~150 KB en base64
const MAX_DATOS_CHARS = 4000000;

const J = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

function igual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}
function hexAleatorio(bytes) { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, '0')).join(''); }
function limpiarTexto(v, max) { return String(v == null ? '' : v).slice(0, max); }
async function leerJSON(request) { try { return (await request.json()) || {}; } catch { return null; } }
function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ---------- almacén con prefijo (datos de una vendedora) ---------- */
function almacen(env, prefijo) {
  const KV = env.CUENTAS_KV;
  return {
    prefijo,
    get: (k) => KV.get(prefijo + k),
    put: (k, v, o) => KV.put(prefijo + k, v, o),
    delete: (k) => KV.delete(prefijo + k),
    async claves(pre, limite) {
      const out = [];
      let cursor;
      do {
        const r = await KV.list({ prefix: prefijo + pre, cursor, limit: limite ? Math.min(1000, limite - out.length) : 1000 });
        for (const x of r.keys) out.push(x.name.slice(prefijo.length));
        cursor = r.list_complete ? undefined : r.cursor;
      } while (cursor && (!limite || out.length < limite));
      return out;
    },
  };
}
async function claves(env, pre, limite) { return almacen(env, '').claves(pre, limite); }
/* El KV real tarda hasta ~1 minuto en reflejar un borrado y limita a 1 escritura por segundo por clave:
   un error en una clave no debe frenar las demás (se reintenta en la próxima tanda). */
async function borrarClaves(kv, lista) {
  let bien = 0;
  for (const k of lista) { try { await kv.delete(k); bien++; } catch (e) { /* se reintenta en la próxima tanda */ } }
  return bien;
}
async function escribirConReintento(kv, k, v, opciones) {
  for (let intento = 0; ; intento++) {
    try { return await kv.put(k, v, opciones); }
    catch (e) { if (intento >= 2) throw e; await new Promise((r) => setTimeout(r, 1100)); }
  }
}
async function leerDatos(kv) { const raw = await kv.get('datos'); return raw ? JSON.parse(raw) : null; }

/* ---------- cuentas de usuario ---------- */
async function hashClave(clave, saltHex) {
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const llave = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, llave, 256);
  return [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function claveValida(c) { return typeof c === 'string' && c.length >= 8 && c.length <= 200; }
function normEmail(e) { return String(e || '').trim().toLowerCase().slice(0, 254); }
async function leerUsuario(env, uid) {
  if (!RE_UID.test(uid || '')) return null;
  const raw = await env.CUENTAS_KV.get('user:' + uid);
  return raw ? JSON.parse(raw) : null;
}
/* Un índice email: no prueba que el correo esté ocupado: la cuenta debe existir, no estar borrándose y seguir usándolo. */
async function correoOcupado(env, email, exceptoUid) {
  const uid = await env.CUENTAS_KV.get('email:' + email);
  if (!uid || uid === exceptoUid) return false;
  const u = await leerUsuario(env, uid);
  return !!u && u.estado !== 'borrando' && u.email === email;
}
async function guardarUsuario(env, u) { await env.CUENTAS_KV.put('user:' + u.uid, JSON.stringify(u)); }
function publicoUsuario(u) { return { uid: u.uid, email: u.email, nombre: u.nombre, estado: u.estado, creado: u.creado }; }
async function nuevaSesion(env, uid) {
  const t = hexAleatorio(24);
  await env.CUENTAS_KV.put('ses:' + t, JSON.stringify({ uid, creado: Date.now() }), { expirationTtl: SESION_DIAS * 86400 });
  return t;
}
async function usuarioDeSesion(env, request) {
  const m = /^Bearer ([a-f0-9]{48})$/.exec(request.headers.get('authorization') || '');
  if (!m) return null;
  const raw = await env.CUENTAS_KV.get('ses:' + m[1]);
  if (!raw) return null;
  const u = await leerUsuario(env, JSON.parse(raw).uid);
  if (!u || u.estado !== 'activo') return null;
  return u;
}
async function bloqueado(env, quien, max) { return (+(await env.CUENTAS_KV.get('intentos:' + quien)) || 0) >= (max || 10); }
async function fallo(env, quien) {
  const n = (+(await env.CUENTAS_KV.get('intentos:' + quien)) || 0) + 1;
  try { await env.CUENTAS_KV.put('intentos:' + quien, String(n), { expirationTtl: 900 }); } catch (e) { /* 429: con un intento que cuente basta */ }
}
async function enviarCorreo(env, para, asunto, html) {
  if (!env.RESEND_API_KEY) return false;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.CORREO_REMITENTE || 'Cuentas de Clientes <noreply@raceclubhub.com>', to: [para], subject: asunto, html }),
  });
  return r.ok;
}
async function crearReset(env, uid) {
  const t = hexAleatorio(24);
  await env.CUENTAS_KV.put('reset:' + t, uid, { expirationTtl: 3600 });
  return t;
}
const hoyCR = (sumar) => new Date(Date.now() - 6 * 3600000 + (sumar || 0) * 86400000).toISOString().slice(0, 10);

/* ---------- validación de los datos de una vendedora ---------- */
const num = (v, max) => { const n = Math.round((+v) * 100) / 100; return isFinite(n) && n >= 0 && n <= max ? n : null; };
function limpiarDatos(body) {
  if (!body || typeof body.config !== 'object' || !body.config || !Array.isArray(body.clientes) || !Array.isArray(body.cuentas)) return { error: 'Formato inválido.' };
  if (body.clientes.length > MAX_CLIENTES) return { error: `Máximo ${MAX_CLIENTES} clientes.` };
  if (body.cuentas.length > MAX_CUENTAS) return { error: `Máximo ${MAX_CUENTAS} cuentas.` };
  const c0 = body.config, rec = c0.recordatorio || {};
  const config = {
    negocio: limpiarTexto(c0.negocio, 60),
    prefijo: String(c0.prefijo || '506').replace(/\D/g, '').slice(0, 4) || '506',
    recordatorio: { activo: rec.activo !== false, hora: RE_HORA.test(rec.hora || '') ? rec.hora : '07:30' },
  };
  const ids = new Set(), clientes = [];
  for (const x of body.clientes) {
    if (!x || !RE_ID.test(x.id || '') || ids.has(x.id)) return { error: 'Un cliente tiene un identificador inválido. Recargá la página.' };
    ids.add(x.id);
    clientes.push({ id: x.id, nombre: limpiarTexto(x.nombre, 80).trim() || 'Sin nombre', telefono: limpiarTexto(x.telefono, 30), notas: limpiarTexto(x.notas, 500), creado: +x.creado || 0 });
  }
  const cuentas = [], idsC = new Set(), idsArt = new Set();
  for (const x of body.cuentas) {
    if (!x || !RE_ID.test(x.id || '') || idsC.has(x.id) || !ids.has(x.clienteId)) return { error: 'Una cuenta tiene datos inválidos. Recargá la página.' };
    idsC.add(x.id);
    const total = num(x.total, 1e9);
    const cuota = x.frecuencia === 'contado' ? total : num(x.cuota, 1e9); // contado: un solo pago por el total
    if (!total || !cuota) return { error: 'Una cuenta tiene un monto inválido.' };
    if (!['semanal', 'quincenal', 'mensual', 'contado', 'dias'].includes(x.frecuencia) || !Logica.esFecha(x.primerPago)) return { error: 'Una cuenta tiene frecuencia o fecha inválida.' };
    let diasMes = ['quincenal', 'mensual', 'dias'].includes(x.frecuencia) ? Logica.normalizarDias(x.diasMes) : [];
    if (x.frecuencia === 'mensual') diasMes = diasMes.slice(0, 1);
    if (x.frecuencia === 'quincenal' && diasMes.length > 2) diasMes = diasMes.slice(0, 2);
    if (x.frecuencia === 'dias' && !diasMes.length) return { error: 'Elegí los días del mes en que se paga.' };
    const diaSemana = x.frecuencia === 'semanal' && Number.isInteger(x.diaSemana) && x.diaSemana >= 0 && x.diaSemana <= 6 ? x.diaSemana : null;
    if (!Array.isArray(x.abonos) || x.abonos.length > MAX_ABONOS) return { error: 'Una cuenta tiene demasiados abonos.' };
    // artículos (una cuenta de versiones viejas trae un solo artículo en texto)
    const legado = !Array.isArray(x.articulos) || !x.articulos.length;
    const arts = legado ? [{ id: x.id, nombre: x.articulo, cantidad: 1, precio: 0, tieneImg: x.tieneImg }] : x.articulos;
    if (arts.length > MAX_ARTICULOS) return { error: `Máximo ${MAX_ARTICULOS} artículos por cuenta.` };
    const articulos = [];
    for (const a of arts) {
      if (!a || !RE_ID.test(a.id || '') || idsArt.has(a.id)) return { error: 'Un artículo tiene un identificador inválido. Recargá la página.' };
      idsArt.add(a.id);
      const precio = num(a.precio || 0, 1e9);
      if (precio == null) return { error: 'Un artículo tiene un precio inválido.' };
      articulos.push({ id: a.id, nombre: limpiarTexto(a.nombre, 120).trim() || 'Artículo', cantidad: Math.max(1, Math.min(999, parseInt(a.cantidad, 10) || 1)), precio, tieneImg: !!a.tieneImg });
    }
    const abIds = new Set(), abonos = [];
    for (const a of x.abonos) {
      const monto = num(a && a.monto, 1e9);
      if (!a || !RE_ID.test(a.id || '') || abIds.has(a.id) || !monto || !Logica.esFecha(a.fecha)) return { error: 'Un abono tiene datos inválidos.' };
      abIds.add(a.id);
      abonos.push({ id: a.id, nro: Math.max(1, Math.min(1e6, a.nro | 0)), fecha: a.fecha, monto, nota: limpiarTexto(a.nota, 200) });
    }
    const cuenta = {
      id: x.id, clienteId: x.clienteId, articulos, detalle: limpiarTexto(x.detalle, 500), frecuencia: x.frecuencia, diasMes, diaSemana, primerPago: x.primerPago, total, cuota,
      estado: x.estado === 'cancelada' ? 'cancelada' : 'activa', creada: +x.creada || 0, abonos,
    };
    Logica.normalizarCuenta(cuenta); // calcula articulo (título) y tieneImg
    cuenta.articulo = limpiarTexto(cuenta.articulo, 160);
    cuentas.push(cuenta);
  }
  return { datos: { config, clientes, cuentas } };
}

/* ======================= Recordatorio diario por correo =======================
   El cron de Cloudflare (cada 10 min) manda, a la hora configurada (07:30 por defecto, hora de Costa Rica),
   los cobros que corresponden hasta hoy: atrasado + de hoy, con el monto total. Solo si hay algo que cobrar. */
function ahoraCR(ms) { const d = new Date(ms - 6 * 3600000); return { fecha: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
const aMin = (h) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
const DIAS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function fechaLargaES(f) { const [y, m, d] = f.split('-').map(Number); return `${DIAS_ES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} de ${MESES_ES[m - 1]}`; }

export function correoCobros(u, datos, hoy, origen, prueba) {
  const cb = Logica.cobros(datos, hoy);
  const negocio = (datos.config && datos.config.negocio) || u.nombre;
  const D = Logica.dinero;
  const pie = 'Recibís este correo porque tenés activado el recordatorio de cobros. Podés cambiarlo en Ajustes.';
  const enlace = origen ? `<p><a href="${esc(origen)}/">Abrir la app</a></p>` : '';
  const aviso = prueba ? '<p>Este es un correo de prueba: así llegan los recordatorios.</p>' : '';
  let cuerpo = aviso;
  if (!cb.lista.length) cuerpo += `<p>Hoy no tenés cobros atrasados ni de hoy.</p>`;
  else {
    cuerpo += `<table style="border-collapse:collapse;margin:0 0 12px"><tr><td style="padding:2px 14px 2px 0">Atrasado</td><td style="text-align:right"><b>${D(cb.atrasado)}</b></td></tr>
<tr><td style="padding:2px 14px 2px 0">De hoy</td><td style="text-align:right"><b>${D(cb.hoy)}</b></td></tr>
<tr><td style="padding:6px 14px 2px 0;border-top:1px solid #ccc">Total que corresponde cobrar</td><td style="text-align:right;border-top:1px solid #ccc;font-size:18px"><b>${D(cb.total)}</b></td></tr></table>`;
    for (const x of cb.lista) {
      const det = [x.r.vencido > 0 ? `atrasado ${D(x.r.vencido)} (${x.r.diasAtraso} ${x.r.diasAtraso === 1 ? 'día' : 'días'})` : '', x.r.deHoy > 0 ? `hoy ${D(x.r.deHoy)}` : ''].filter(Boolean).join(' · ');
      cuerpo += `<div style="border-left:4px solid ${x.r.vencido > 0 ? '#c92a2a' : '#333'};padding:6px 10px;margin:0 0 8px;background:#f5f5f5">
<div><b>${esc(x.cliente.nombre)}</b> · ${esc(x.cuenta.articulo)}</div>
<div><b>${D(x.r.corresponde)}</b> <span style="color:#555">(${esc(det)})</span></div>
<div style="font-size:13px;color:#555">Saldo de la cuenta: ${D(x.r.saldo)}</div></div>`;
    }
  }
  const prox = Logica.proximos(datos, hoy, 7);
  if (prox.length) {
    cuerpo += `<h3 style="margin:16px 0 6px;font-size:15px">Próximos 7 días</h3>`;
    for (const g of prox) {
      cuerpo += `<div style="margin:8px 0 2px"><b>${esc(Logica.etiquetaFecha(g.fecha, hoy))}</b> · ${D(g.total)}</div>`;
      for (const x of g.items) cuerpo += `<div style="padding:2px 0 2px 10px;color:#333">${esc(x.cliente.nombre)} · ${esc(x.cuenta.articulo)}: ${D(x.monto)}</div>`;
    }
  }
  const n = cb.lista.length;
  const asunto = `${prueba ? 'Prueba: ' : ''}${n ? `Cobros de hoy: ${D(cb.total)} (${n} ${n === 1 ? 'cuenta' : 'cuentas'})` : 'Hoy no tenés cobros pendientes'}`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:560px;margin:0 auto;padding:16px"><h2 style="margin:0 0 12px;font-size:18px">${esc(negocio)} · ${esc(fechaLargaES(hoy))}</h2>${cuerpo}${enlace}<p style="margin:18px 0 0;font-size:12px;color:#777">${pie}</p></div>`;
  return { n, asunto, html, total: cb.total };
}

/* Revisa todas las cuentas y manda lo que toque en este momento. Devuelve un resumen (para pruebas). */
export async function recordatorios(env, ahoraMs) {
  const res = { enviados: 0, omitidos: 0, errores: 0 };
  if (!env.CUENTAS_KV || !env.RESEND_API_KEY) { res.sinCorreo = true; return res; }
  const ahora = ahoraCR(ahoraMs == null ? Date.now() : ahoraMs);
  const origen = (await env.CUENTAS_KV.get('origen')) || env.SITIO_URL || '';
  for (const k of await claves(env, 'user:')) {
    try {
      const u = await leerUsuario(env, k.slice(5));
      if (!u || u.estado !== 'activo' || !RE_EMAIL.test(u.email || '')) { res.omitidos++; continue; }
      const kv = almacen(env, `u:${u.uid}:`);
      const datos = await leerDatos(kv);
      const r = datos && datos.config && datos.config.recordatorio;
      if (!datos || !(datos.cuentas || []).length || (r && r.activo === false)) { res.omitidos++; continue; }
      const hora = r && RE_HORA.test(r.hora || '') ? r.hora : '07:30';
      if (ahora.min < aMin(hora)) { res.omitidos++; continue; }
      const marca = 'rec:d:' + ahora.fecha;
      if (await kv.get(marca)) { res.omitidos++; continue; }
      const c = correoCobros(u, datos, ahora.fecha, origen);
      if (!c.n) { await kv.put(marca, '0', { expirationTtl: 3 * 86400 }); continue; } // nada que cobrar: no se manda ni se vuelve a revisar
      if (await enviarCorreo(env, u.email, c.asunto, c.html)) { await kv.put(marca, '1', { expirationTtl: 3 * 86400 }); res.enviados++; } else res.errores++;
    } catch (e) { res.errores++; }
  }
  return res;
}

/* ---------- búsqueda de fotos de artículos (Pixabay o Pexels, la que tenga llave) ---------- */
const hayFotos = (env) => !!(env.PIXABAY_API_KEY || env.PEXELS_API_KEY);
const HOSTS_FOTOS = new Set(['images.pexels.com', 'pixabay.com', 'cdn.pixabay.com']);
async function buscarImagenes(env, q) {
  if (env.PIXABAY_API_KEY) {
    const r = await fetch('https://pixabay.com/api/?image_type=photo&safesearch=true&lang=es&per_page=9&key=' + encodeURIComponent(env.PIXABAY_API_KEY) + '&q=' + encodeURIComponent(q));
    if (!r.ok) return null;
    const j = await r.json();
    return { fuente: 'Pixabay', fotos: (j.hits || []).map((p) => ({ id: p.id, thumb: p.previewURL, url: p.webformatURL, autor: limpiarTexto(p.user, 60) })).filter((p) => p.thumb && p.url) };
  }
  const r = await fetch('https://api.pexels.com/v1/search?per_page=9&orientation=square&locale=es-ES&query=' + encodeURIComponent(q), { headers: { authorization: env.PEXELS_API_KEY } });
  if (!r.ok) return null;
  const j = await r.json();
  return { fuente: 'Pexels', fotos: (j.photos || []).map((p) => ({ id: p.id, thumb: p.src && (p.src.tiny || p.src.small), url: p.src && p.src.medium, autor: limpiarTexto(p.photographer, 60) })).filter((p) => p.thumb && p.url) };
}

export async function onRequest({ request, env, params }) {
  try {
    if (!env.CUENTAS_KV) return J({ error: 'Falta el binding CUENTAS_KV en Cloudflare.' }, 500);
    if (!env.CLAVE_EDICION) return J({ error: 'Falta el secreto CLAVE_EDICION en Cloudflare.' }, 500);

    const partes = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
    const [recurso, a] = partes;
    const m = request.method;
    const KV = env.CUENTAS_KV;
    const origen = new URL(request.url).origin;

    // ======================= Registro, entrada, contraseña =======================
    if (recurso === 'auth' && m === 'POST') {
      const body = a === 'salir' ? {} : await leerJSON(request);
      if (!body) return J({ error: 'Datos inválidos.' }, 400);

      if (a === 'registro') {
        const codigo = String(body.codigo || '').trim().toUpperCase();
        const email = normEmail(body.email);
        const nombre = limpiarTexto(body.nombre, 60).trim();
        if (!/^[A-Z0-9]{6,12}$/.test(codigo)) return J({ error: 'Código de invitación inválido.' }, 400);
        if (await bloqueado(env, 'inv')) return J({ error: 'Demasiados intentos. Esperá 15 minutos.' }, 429);
        const inv = await KV.get('inv:' + codigo);
        if (!inv) { await fallo(env, 'inv'); return J({ error: 'Ese código de invitación no existe o ya se usó.' }, 400); }
        if (!RE_EMAIL.test(email)) return J({ error: 'Escribí un correo válido.' }, 400);
        if (!claveValida(body.clave)) return J({ error: 'La contraseña debe tener al menos 8 caracteres.' }, 400);
        if (nombre.length < 2) return J({ error: 'Escribí tu nombre o el de tu negocio.' }, 400);
        if (await correoOcupado(env, email)) return J({ error: 'Ya existe una cuenta con ese correo. Si la acabás de borrar, esperá un minuto y probá de nuevo.' }, 409);
        const uid = hexAleatorio(8), salt = hexAleatorio(16);
        const u = { uid, email, nombre, salt, hash: await hashClave(body.clave, salt), estado: 'activo', creado: Date.now(), invitacion: JSON.parse(inv).nota || '' };
        await guardarUsuario(env, u);
        await KV.put('email:' + email, uid);
        await KV.delete('inv:' + codigo); // un solo uso
        return J({ ok: true, sesion: await nuevaSesion(env, uid), cuenta: publicoUsuario(u) });
      }
      if (a === 'login') {
        const email = normEmail(body.email);
        if (await bloqueado(env, 'e:' + email)) return J({ error: 'Demasiados intentos. Esperá 15 minutos.' }, 429);
        const uid = await KV.get('email:' + email);
        const u0 = uid && (await leerUsuario(env, uid));
        const u = u0 && u0.email === email ? u0 : null;
        if (!u || typeof body.clave !== 'string' || !igual(await hashClave(body.clave, u.salt), u.hash)) {
          await fallo(env, 'e:' + email);
          return J({ error: 'Correo o contraseña incorrectos.' }, 401);
        }
        if (u.estado !== 'activo') return J({ error: 'Esta cuenta está suspendida. Escribile a la administradora.' }, 403);
        return J({ ok: true, sesion: await nuevaSesion(env, uid), cuenta: publicoUsuario(u) });
      }
      if (a === 'olvido') {
        const email = normEmail(body.email);
        if (!env.RESEND_API_KEY) return J({ ok: true, sinCorreo: true });
        if (await bloqueado(env, 'o:' + email)) return J({ ok: true });
        await fallo(env, 'o:' + email);
        const uid = await KV.get('email:' + email);
        const u = uid && (await leerUsuario(env, uid));
        if (u && u.estado === 'activo') {
          const t = await crearReset(env, uid);
          const enlace = `${origen}/?reset=${t}`;
          await enviarCorreo(env, email, 'Cambiar tu contraseña',
            `<p>Hola,</p><p>Para elegir una contraseña nueva tocá este enlace (vence en 1 hora):</p><p><a href="${enlace}">${enlace}</a></p><p>Si no lo pediste, ignorá este correo.</p>`);
        }
        return J({ ok: true });
      }
      if (a === 'restablecer') {
        if (!/^[a-f0-9]{48}$/.test(body.token || '')) return J({ error: 'Enlace inválido.' }, 400);
        if (!claveValida(body.clave)) return J({ error: 'La contraseña debe tener al menos 8 caracteres.' }, 400);
        const uid = await KV.get('reset:' + body.token);
        const u = uid && (await leerUsuario(env, uid));
        if (!u) return J({ error: 'El enlace venció o ya se usó. Pedí uno nuevo.' }, 400);
        u.salt = hexAleatorio(16); u.hash = await hashClave(body.clave, u.salt);
        await guardarUsuario(env, u);
        await KV.delete('reset:' + body.token);
        await KV.delete('intentos:e:' + u.email);
        return J({ ok: true, sesion: await nuevaSesion(env, uid), cuenta: publicoUsuario(u) });
      }
      if (a === 'salir') {
        const mm = /^Bearer ([a-f0-9]{48})$/.exec(request.headers.get('authorization') || '');
        if (mm) await KV.delete('ses:' + mm[1]);
        return J({ ok: true });
      }
      return J({ error: 'No encontrado.' }, 404);
    }

    if (recurso === 'admin') return await rutaAdmin(request, env, partes.slice(1), origen);

    // ======================= Con sesión =======================
    const yo = await usuarioDeSesion(env, request);
    if (!yo) return J({ error: 'Tu sesión venció. Entrá de nuevo.' }, 401);
    const kv = almacen(env, `u:${yo.uid}:`);

    if (recurso === 'cuenta') {
      if (m === 'GET' && !a) return J(Object.assign(publicoUsuario(yo), { correoActivo: !!env.RESEND_API_KEY, imagenesActivas: hayFotos(env) }));
      if (m === 'POST' && a === 'correo') {
        const body = await leerJSON(request);
        if (!body || typeof body.clave !== 'string' || !igual(await hashClave(body.clave, yo.salt), yo.hash)) return J({ error: 'La contraseña no es correcta.' }, 400);
        const nuevo = normEmail(body.email);
        if (!RE_EMAIL.test(nuevo)) return J({ error: 'Escribí un correo válido.' }, 400);
        if (nuevo === yo.email) return J({ ok: true, email: nuevo });
        if (await correoOcupado(env, nuevo, yo.uid)) return J({ error: 'Ese correo ya lo usa otra cuenta.' }, 409);
        await KV.put('email:' + nuevo, yo.uid);
        await KV.delete('email:' + yo.email);
        yo.email = nuevo; await guardarUsuario(env, yo);
        return J({ ok: true, email: nuevo });
      }
      if (m === 'POST' && a === 'clave') {
        const body = await leerJSON(request);
        if (!body || typeof body.actual !== 'string' || !igual(await hashClave(body.actual, yo.salt), yo.hash)) return J({ error: 'La contraseña actual no es correcta.' }, 400);
        if (!claveValida(body.nueva)) return J({ error: 'La contraseña nueva debe tener al menos 8 caracteres.' }, 400);
        yo.salt = hexAleatorio(16); yo.hash = await hashClave(body.nueva, yo.salt);
        await guardarUsuario(env, yo);
        return J({ ok: true });
      }
      if (m === 'POST' && a === 'recordatorio-prueba') {
        if (!env.RESEND_API_KEY) return J({ error: 'El envío de correos todavía no está activado. Pedile a la administradora que agregue RESEND_API_KEY en Cloudflare.' }, 409);
        if (await bloqueado(env, 'rp:' + yo.uid)) return J({ error: 'Ya mandaste varias pruebas. Esperá unos minutos.' }, 429);
        await fallo(env, 'rp:' + yo.uid);
        const datos = (await leerDatos(kv)) || { config: {}, clientes: [], cuentas: [] };
        const c = correoCobros(yo, datos, hoyCR(0), origen, true);
        if (!(await enviarCorreo(env, yo.email, c.asunto, c.html))) return J({ error: 'No se pudo enviar el correo. Revisá la clave de Resend o el dominio verificado.' }, 502);
        return J({ ok: true, correo: yo.email, cuentas: c.n });
      }
    }

    if (recurso === 'datos') {
      if (m === 'GET') {
        const d = await leerDatos(kv);
        if ((await KV.get('origen')) !== origen) await KV.put('origen', origen); // para los enlaces de los correos programados
        const extra = { cuenta: publicoUsuario(yo), correoActivo: !!env.RESEND_API_KEY, imagenesActivas: hayFotos(env) };
        if (!d) return J(Object.assign({ vacio: true, rev: 0 }, extra));
        return J(Object.assign({ rev: d.rev || 0, config: d.config, clientes: d.clientes || [], cuentas: d.cuentas || [] }, extra));
      }
      if (m === 'PUT') {
        const body = await leerJSON(request);
        const v = limpiarDatos(body);
        if (v.error) return J({ error: v.error }, 400);
        const actual = await leerDatos(kv);
        const revActual = actual ? actual.rev || 0 : 0;
        if ((body.rev | 0) !== revActual) return J({ error: 'Los datos cambiaron en otro dispositivo. Recargá la página.', rev: revActual }, 409);
        const nuevo = { rev: revActual + 1, config: v.datos.config, clientes: v.datos.clientes, cuentas: v.datos.cuentas };
        const texto = JSON.stringify(nuevo);
        if (texto.length > MAX_DATOS_CHARS) return J({ error: 'Demasiados datos.' }, 413);
        await escribirConReintento(kv, 'datos', texto);
        // Las fotos de cuentas que ya no existen se borran
        const vivas = new Set(nuevo.cuentas.flatMap((c) => c.articulos.map((a) => a.id)));
        for (const c of actual ? actual.cuentas || [] : []) for (const a of c.articulos || [{ id: c.id }]) if (!vivas.has(a.id)) { try { await kv.delete('img:' + a.id); } catch (e) { /* ya borrada */ } }
        return J({ ok: true, rev: nuevo.rev });
      }
    }

    if (recurso === 'img' && RE_ID.test(a || '')) {
      if (m === 'GET') {
        const raw = await kv.get('img:' + a);
        return raw ? J({ data: raw }) : J({ error: 'Sin foto.' }, 404);
      }
      if (m === 'PUT') {
        const body = await leerJSON(request);
        const d = body && body.data;
        if (typeof d !== 'string' || !d.startsWith('data:image/jpeg;base64,') || d.length > MAX_IMG_CHARS) return J({ error: 'La foto no es válida o es muy pesada.' }, 400);
        const datos = await leerDatos(kv);
        if (!datos || !(datos.cuentas || []).some((c) => (c.articulos || [{ id: c.id }]).some((x) => x.id === a))) return J({ error: 'Ese artículo no existe. Guardá la cuenta primero.' }, 404);
        await escribirConReintento(kv, 'img:' + a, d);
        return J({ ok: true });
      }
      if (m === 'DELETE') { try { await kv.delete('img:' + a); } catch (e) { /* ya borrada */ } return J({ ok: true }); }
    }

    if (recurso === 'imagenes' && m === 'GET') {
      if (!hayFotos(env)) return J({ activo: false, fotos: [] });
      const q = limpiarTexto(new URL(request.url).searchParams.get('q'), 80).trim();
      if (q.length < 2) return J({ activo: true, fotos: [] });
      if (await bloqueado(env, 'px:' + yo.uid, 40)) return J({ error: 'Demasiadas búsquedas seguidas. Esperá unos minutos.' }, 429);
      await fallo(env, 'px:' + yo.uid); // máximo 40 búsquedas cada 15 minutos
      const res = await buscarImagenes(env, q);
      if (!res) return J({ error: 'No se pudo buscar fotos ahora.' }, 502);
      return J({ activo: true, fuente: res.fuente, fotos: res.fotos });
    }
    // Baja la foto elegida (solo desde Pixabay o Pexels) para que el navegador la achique y la guarde
    if (recurso === 'imagen-remota' && m === 'POST') {
      const body = await leerJSON(request);
      let u;
      try { u = new URL(String(body && body.url)); } catch { return J({ error: 'Enlace inválido.' }, 400); }
      if (u.protocol !== 'https:' || !HOSTS_FOTOS.has(u.hostname)) return J({ error: 'Solo se aceptan fotos de Pixabay o Pexels.' }, 400);
      const r = await fetch(u.href);
      const tipo = r.headers.get('content-type') || '';
      if (!r.ok || !/^image\/(jpeg|png|webp)/.test(tipo)) return J({ error: 'No se pudo bajar la foto.' }, 502);
      const bytes = await r.arrayBuffer();
      if (bytes.byteLength > 3000000) return J({ error: 'La foto es muy pesada.' }, 413);
      return new Response(bytes, { headers: { 'content-type': tipo, 'cache-control': 'no-store' } });
    }

    return J({ error: 'No encontrado.' }, 404);
  } catch (e) {
    return J({ error: 'Error del servidor: ' + (e && e.message ? e.message : e) }, 500);
  }
}

/* ======================= Rutas de la administradora =======================
   GET    /api/admin/estado                     cuentas e invitaciones
   POST   /api/admin/invitaciones {nota}        crea un código de un solo uso
   DELETE /api/admin/invitaciones/:codigo
   POST   /api/admin/usuarios/:uid/estado {estado: activo|suspendido}
   POST   /api/admin/usuarios/:uid/correo {email}
   POST   /api/admin/usuarios/:uid/reset        enlace para elegir contraseña nueva (1 hora)
   POST   /api/admin/usuarios/:uid/borrar {confirmar}   por tandas: repetir mientras pendiente */
const LETRAS_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I
function nuevoCodigo() { const a = new Uint8Array(8); crypto.getRandomValues(a); return [...a].map((x) => LETRAS_CODIGO[x % LETRAS_CODIGO.length]).join(''); }
async function rutaAdmin(request, env, partes, origen) {
  const KV = env.CUENTAS_KV;
  const [r1, r2, r3] = partes;
  const m = request.method;
  if (await bloqueado(env, 'admin')) return J({ error: 'Demasiados intentos. Esperá 15 minutos.' }, 429);
  if (!igual((request.headers.get('x-clave') || '').trim(), String(env.CLAVE_EDICION).trim())) {
    await fallo(env, 'admin');
    return J({ error: 'Clave incorrecta.' }, 401);
  }
  if (r1 === 'estado' && m === 'GET') {
    const usuarios = [];
    for (const k of await claves(env, 'user:')) {
      const u = await leerUsuario(env, k.slice(5));
      if (!u) continue;
      const d = await leerDatos(almacen(env, `u:${u.uid}:`));
      usuarios.push(Object.assign(publicoUsuario(u), { clientes: d ? (d.clientes || []).length : 0, cuentas: d ? (d.cuentas || []).length : 0 }));
    }
    const invitaciones = [];
    for (const k of await claves(env, 'inv:')) {
      const raw = await KV.get(k);
      if (raw) invitaciones.push(Object.assign({ codigo: k.slice(4) }, JSON.parse(raw)));
    }
    // Las listas de KV tardan hasta ~1 minuto en mostrar claves NUEVAS: los códigos recién creados se piden aparte (?codigos=A,B)
    const pedidos = (new URL(request.url).searchParams.get('codigos') || '').split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z0-9]{6,12}$/.test(x)).slice(0, 20);
    for (const c of pedidos) {
      if (invitaciones.some((i) => i.codigo === c)) continue;
      const raw = await KV.get('inv:' + c);
      if (raw) invitaciones.push(Object.assign({ codigo: c }, JSON.parse(raw)));
    }
    return J({ usuarios: usuarios.sort((x, y) => x.creado - y.creado), invitaciones: invitaciones.sort((x, y) => x.creado - y.creado), correo: !!env.RESEND_API_KEY, imagenes: hayFotos(env) });
  }
  if (r1 === 'invitaciones') {
    if (m === 'POST' && !r2) {
      const body = (await leerJSON(request)) || {};
      const codigo = nuevoCodigo();
      await KV.put('inv:' + codigo, JSON.stringify({ nota: limpiarTexto(body.nota, 80).trim(), creado: Date.now() }));
      return J({ ok: true, codigo });
    }
    if (m === 'DELETE' && /^[A-Z0-9]{6,12}$/.test(r2 || '')) { await KV.delete('inv:' + r2); return J({ ok: true }); }
  }
  if (r1 === 'usuarios' && RE_UID.test(r2 || '') && m === 'POST') {
    const u = await leerUsuario(env, r2);
    if (!u) return J({ error: 'Esa cuenta no existe.' }, 404);
    if (r3 === 'estado') {
      const body = (await leerJSON(request)) || {};
      if (!['activo', 'suspendido'].includes(body.estado) || u.estado === 'borrando') return J({ error: 'Estado inválido.' }, 400);
      u.estado = body.estado; await guardarUsuario(env, u);
      return J({ ok: true });
    }
    if (r3 === 'correo') {
      const body = (await leerJSON(request)) || {};
      const nuevo = normEmail(body.email);
      if (!RE_EMAIL.test(nuevo)) return J({ error: 'Escribí un correo válido.' }, 400);
      if (nuevo === u.email) return J({ ok: true, email: nuevo });
      if (u.estado === 'borrando') return J({ error: 'Esa cuenta se está borrando.' }, 409);
      if (await correoOcupado(env, nuevo, u.uid)) return J({ error: 'Ese correo ya lo usa otra cuenta.' }, 409);
      await KV.put('email:' + nuevo, u.uid);
      await KV.delete('email:' + u.email);
      await KV.delete('intentos:e:' + u.email);
      u.email = nuevo; await guardarUsuario(env, u);
      return J({ ok: true, email: nuevo });
    }
    if (r3 === 'reset') { const t = await crearReset(env, u.uid); return J({ ok: true, enlace: `${origen}/?reset=${t}` }); }
    if (r3 === 'borrar') {
      const body = (await leerJSON(request)) || {};
      if (String(body.confirmar || '').trim() !== 'BORRAR' && normEmail(body.confirmar) !== u.email) return J({ error: 'Para borrar, escribí BORRAR.' }, 400);
      const kv = almacen(env, `u:${u.uid}:`);
      if (u.estado !== 'borrando') {
        u.estado = 'borrando'; await guardarUsuario(env, u);
        await KV.delete('email:' + u.email);
        return J({ ok: true, pendiente: true, borradas: 0 });
      }
      const lote = await kv.claves('', 300);
      const hechas = await borrarClaves(kv, lote);
      if (lote.length) return J({ ok: true, pendiente: true, borradas: hechas });
      try { if ((await KV.get('email:' + u.email)) === u.uid) await KV.delete('email:' + u.email); } catch (e) { /* ya borrado */ }
      await KV.delete('user:' + u.uid);
      return J({ ok: true, pendiente: false });
    }
  }
  return J({ error: 'No encontrado.' }, 404);
}

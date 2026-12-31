'use strict';
/* Cuentas de Clientes: panel de la vendedora. Todo se guarda en el servidor (Workers KV) con su sesión. */
(function () {
  const L = window.Logica;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const D = (n) => L.dinero(n);
  const CLAVE_SES = 'cuentas_sesion';
  const FREC = L.FRECUENCIAS;
  const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

  const S = { sesion: null, rev: 0, config: { negocio: '', prefijo: '506', recordatorio: { activo: true, hora: '07:30' } }, clientes: [], cuentas: [], cuenta: null, correoActivo: false, imagenesActivas: false };
  const V = { vista: 'hoy', clienteId: null, cuentaId: null, buscar: '' };

  /* ---------- servidor ---------- */
  async function api(metodo, ruta, cuerpo) {
    const h = {};
    if (S.sesion) h.authorization = 'Bearer ' + S.sesion;
    if (cuerpo) h['content-type'] = 'application/json';
    const r = await fetch('/api/' + ruta, { method: metodo, headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    let j = {}; try { j = await r.json(); } catch (e) { /* sin cuerpo */ }
    if (r.status === 401 && S.sesion && !ruta.startsWith('auth/')) { cerrarLocal(); throw new Error(j.error || 'Tu sesión venció. Entrá de nuevo.'); }
    if (!r.ok) { const e = new Error(j.error || 'Error ' + r.status); e.status = r.status; e.datos = j; throw e; }
    return j;
  }

  /* ---------- guardar (una a la vez; si hay cambios mientras guarda, vuelve a guardar) ---------- */
  let guardando = null, pendiente = false;
  function estado(t, mal) { const e = $('#guardado'); e.textContent = t; e.className = mal ? 'mal' : ''; }
  function guardar() {
    pendiente = true;
    if (!guardando) guardando = ciclo();
    return guardando;
  }
  async function ciclo() {
    estado('Guardando…');
    let ok = true;
    try {
      while (pendiente) {
        pendiente = false;
        const r = await api('PUT', 'datos', { rev: S.rev, config: S.config, clientes: S.clientes, cuentas: S.cuentas });
        S.rev = r.rev;
      }
      estado('Guardado ✓');
    } catch (e) {
      ok = false; pendiente = false;
      estado('Sin guardar ✗', true);
      if (e.status === 409) { alert('Los datos cambiaron en otro dispositivo. Se va a recargar la página.'); location.reload(); }
      else aviso(e.message, true);
    } finally { guardando = null; }
    return ok;
  }
  function aviso(t, mal) {
    const e = document.createElement('div');
    e.className = 'toast' + (mal ? ' mal' : ''); e.textContent = t; e.setAttribute('role', 'status');
    document.body.appendChild(e);
    setTimeout(() => e.remove(), mal ? 7000 : 3000);
  }

  /* ---------- fotos de artículos ---------- */
  const imgs = new Map(); // id de cuenta -> foto (data:) o null
  async function cargarImg(id) {
    if (imgs.has(id)) return imgs.get(id);
    try { imgs.set(id, (await api('GET', 'img/' + id)).data); } catch (e) { imgs.set(id, null); }
    return imgs.get(id);
  }
  function pintarImgs(raiz) {
    $$('img[data-img]', raiz).forEach(async (el) => {
      const a = articuloPorId(el.dataset.img);
      if (!a || !a.tieneImg) return;
      const d = await cargarImg(a.id);
      if (d && el.isConnected) el.src = d;
    });
  }
  const articuloPorId = (id) => { for (const c of S.cuentas) { const a = c.articulos.find((x) => x.id === id); if (a) return a; } return null; };
  const fotoDe = (c) => c.articulos.find((a) => a.tieneImg);
  const miniatura = (c) => { const a = fotoDe(c); return a ? `<img data-img="${esc(a.id)}" src="${PIXEL}" alt="">` : '📦'; };
  function reducirImagen(blob, max) {
    max = max || 480;
    return new Promise((ok, mal) => {
      const url = URL.createObjectURL(blob);
      const im = new Image();
      im.onload = () => {
        URL.revokeObjectURL(url);
        const k = Math.min(1, max / Math.max(im.width, im.height));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
        const cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height);
        let q = 0.78, d = cv.toDataURL('image/jpeg', q);
        while (d.length > 190000 && q > 0.3) { q -= 0.1; d = cv.toDataURL('image/jpeg', q); }
        if (d.length > 190000) mal(new Error('La foto es muy pesada.')); else ok(d);
      };
      im.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No se pudo leer la foto.')); };
      im.src = url;
    });
  }

  /* ---------- pantallas ---------- */
  const cont = () => $('#contenido');
  function cliente(id) { return S.clientes.find((x) => x.id === id); }
  function cuenta(id) { return S.cuentas.find((x) => x.id === id); }
  function cuentasDe(clienteId) { return S.cuentas.filter((c) => c.clienteId === clienteId); }
  const etiquetaEstado = (r) => ({
    atrasada: `<span class="etiqueta rojo">Atrasada${r.diasAtraso ? ' · ' + r.diasAtraso + ' d' : ''}</span>`,
    saldada: '<span class="etiqueta verde">Pagada</span>',
    cancelada: '<span class="etiqueta gris">Cancelada</span>',
    'al-dia': '<span class="etiqueta verde">Al día</span>',
  }[r.estado]);

  function render() {
    $$('#nav button').forEach((b) => b.classList.toggle('activa', b.dataset.vista === V.vista || (V.vista === 'cliente' || V.vista === 'cuenta') && b.dataset.vista === 'clientes'));
    const cb = L.cobros(S, hoy());
    const b = $('#b-hoy'); b.textContent = cb.lista.length; b.classList.toggle('oculto', !cb.lista.length);
    const atras = $('#btn-atras');
    atras.classList.toggle('oculto', V.vista !== 'cliente' && V.vista !== 'cuenta');
    let html = '', titulo = 'Cuentas';
    if (V.vista === 'hoy') { titulo = 'Cobros de hoy'; html = vistaHoy(cb); }
    else if (V.vista === 'clientes') { titulo = 'Clientes'; html = vistaClientes(); }
    else if (V.vista === 'cliente') { const c = cliente(V.clienteId); if (!c) return ir('clientes'); titulo = c.nombre; html = vistaCliente(c); }
    else if (V.vista === 'cuenta') { const c = cuenta(V.cuentaId); if (!c) return ir('clientes'); titulo = c.articulo; html = vistaCuenta(c); }
    else if (V.vista === 'ajustes') { titulo = 'Ajustes'; html = vistaAjustes(); }
    $('#titulo').textContent = titulo;
    cont().innerHTML = html;
    pintarImgs(cont());
  }
  function ir(vista, clienteId, cuentaId) {
    V.vista = vista;
    if (vista === 'cuenta') V.abonosAbiertos = false; // al entrar a una cuenta, solo se ve el último abono
    if (clienteId !== undefined) V.clienteId = clienteId;
    if (cuentaId !== undefined) V.cuentaId = cuentaId;
    render(); window.scrollTo(0, 0);
  }

  const detalleCobro = (r) => (r.vencido > 0 ? `<span style="color:var(--rojo)">Atrasado ${D(r.vencido)} · ${r.diasAtraso} ${r.diasAtraso === 1 ? 'día' : 'días'}</span>` : (r.activa && r.proxima ? `Próximo: ${L.fechaCorta(r.proxima.fecha)} · ${D(r.proxima.falta)}` : ''));
  function filaCuenta(c, cli, r, extra) {
    const det = detalleCobro(r);
    return `<div class="fila-item ${r.vencido > 0 ? 'atrasada' : ''}" data-acc="ver-cuenta" data-id="${esc(c.id)}">
      <div class="mini">${miniatura(c)}</div>
      <div class="cuerpo"><div class="t">${cli ? esc(cli.nombre) : esc(c.articulo)}</div>
        <div class="s">${cli ? esc(c.articulo) + ' · ' : ''}Saldo ${D(r.saldo)}</div><div class="s">${det}</div></div>${extra || ''}</div>`;
  }
  function vistaHoy(cb) {
    const h0 = hoy();
    const porCobrar = S.cuentas.reduce((s, c) => { const r = L.resumen(c, h0); return r.activa ? s + r.saldo : s; }, 0);
    const prox = L.proximos(S, h0, 7); // solo la semana que viene; si no hay nada, no se muestra la sección
    let h = `<div class="resumen"><div class="atras"><small>Atrasado</small><b>${D(cb.atrasado)}</b></div><div><small>De hoy</small><b>${D(cb.hoy)}</b></div><div><small>Total a cobrar</small><b>${D(cb.total)}</b></div></div>`;
    if (!S.clientes.length) return h + `<div class="tarjeta"><h2>Bienvenida 👋</h2><p>Empezá creando tu primer cliente en la pestaña <b>Clientes</b>. Dentro de cada cliente agregás sus cuentas.</p><button class="btn" data-acc="ir-clientes">Ir a Clientes</button></div>`;
    h += `<h2 class="sec-tit">Atrasados y de hoy</h2>`;
    if (!cb.lista.length) h += `<p class="vacio-msg">🎉 No tenés cobros atrasados ni para hoy.</p>`;
    else h += cb.lista.map((x) => filaCuenta(x.cuenta, x.cliente, x.r, `<div class="acc"><b>${D(x.r.corresponde)}</b><button class="btn chico" data-acc="abonar" data-id="${esc(x.cuenta.id)}">Abonar</button></div>`)).join('');
    if (prox.length) h += `<h2 class="sec-tit">Próximos cobros <span class="nota">(próximos 7 días)</span></h2>` + prox.map((g) => `<div class="grupo-fecha"><span>${esc(L.etiquetaFecha(g.fecha, h0))}</span><b>${D(g.total)}</b></div>` + g.items.map((x) => `<div class="fila-item" data-acc="ver-cuenta" data-id="${esc(x.cuenta.id)}"><div class="mini">${miniatura(x.cuenta)}</div><div class="cuerpo"><div class="t">${esc(x.cliente.nombre)}</div><div class="s">${esc(x.cuenta.articulo)} · pago ${x.n}</div></div><b>${D(x.monto)}</b></div>`).join('')).join('');
    return h + `<p class="nota" style="text-align:center;margin-top:1rem">Saldo total por cobrar: <b>${D(porCobrar)}</b></p>`;
  }
  function vistaClientes() {
    return `<div class="fila entre" style="margin-bottom:.7rem"><input type="search" id="buscar" placeholder="Buscar cliente…" value="${esc(V.buscar)}" style="flex:1"><button class="btn" data-acc="nuevo-cliente">+ Cliente</button></div><div id="lista-clientes">${listaClientes()}</div>`;
  }
  function listaClientes() {
    const q = V.buscar.trim().toLowerCase();
    const lista = S.clientes.filter((c) => !q || c.nombre.toLowerCase().includes(q) || (c.telefono || '').includes(q)).sort((a, b) => a.nombre.localeCompare(b.nombre));
    if (!lista.length) return `<p class="vacio-msg">${S.clientes.length ? 'No hay clientes con ese nombre.' : 'Todavía no tenés clientes. Tocá “+ Cliente”.'}</p>`;
    return lista.map((c) => {
      const rs = cuentasDe(c.id).map((x) => L.resumen(x, hoy()));
      const act = rs.filter((r) => r.activa), saldo = act.reduce((s, r) => s + r.saldo, 0), atras = rs.some((r) => r.estado === 'atrasada');
      return `<div class="fila-item" data-acc="ver-cliente" data-id="${esc(c.id)}"><div class="mini carpeta">📁</div>
        <div class="cuerpo"><div class="t">${esc(c.nombre)}${atras ? '<span class="etiqueta rojo">Atrasada</span>' : ''}</div>
        <div class="s">${act.length} ${act.length === 1 ? 'cuenta activa' : 'cuentas activas'}${rs.length > act.length ? ' · ' + (rs.length - act.length) + ' cerradas' : ''}</div></div>
        <div style="text-align:right"><small class="nota">Saldo</small><div><b>${D(saldo)}</b></div></div></div>`;
    }).join('');
  }
  function vistaCliente(c) {
    const cs = cuentasDe(c.id).map((x) => ({ x, r: L.resumen(x, hoy()) })).sort((a, b) => (b.r.activa - a.r.activa) || (b.x.creada - a.x.creada));
    const wa = L.telefonoWa(c.telefono, S.config.prefijo);
    let h = `<div class="tarjeta"><div class="fila entre"><div><b>${esc(c.nombre)}</b><div class="nota">${esc(c.telefono || 'Sin teléfono')}</div></div>
      <div class="fila"><button class="btn chico sec" data-acc="editar-cliente">✏️ Editar</button>${wa ? `<a class="btn chico verde" href="https://wa.me/${wa}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}</div></div>
      ${c.notas ? `<p class="nota" style="white-space:pre-wrap;margin-bottom:0">${esc(c.notas)}</p>` : ''}</div>
      <div class="fila entre" style="margin-bottom:.6rem"><h2 style="margin:0">Cuentas</h2><button class="btn" data-acc="nueva-cuenta">+ Nueva cuenta</button></div>`;
    h += cs.length ? '<div class="clientes-grid">' + cs.map(({ x, r }) => `<div class="cliente-card${r.vencido > 0 ? ' atrasada' : ''}" data-acc="ver-cuenta" data-id="${esc(x.id)}">
        <div class="cc-top"><div class="mini">${miniatura(x)}</div>${etiquetaEstado(r)}</div>
        <div class="cc-nombre">${esc(x.articulo)}</div>
        <div class="s">${esc(L.descFrecuencia(x))}</div>
        <div class="s">${detalleCobro(r)}</div>
        <div class="cc-saldo"><small>Saldo</small><b>${D(r.saldo)}</b></div></div>`).join('') + '</div>' : '<p class="vacio-msg">Este cliente todavía no tiene cuentas.</p>';
    return h + `<p style="text-align:center;margin-top:1.5rem"><button class="btn chico rojo" data-acc="borrar-cliente">Eliminar cliente</button></p>`;
  }
  function vistaCuenta(c) {
    const cli = cliente(c.clienteId) || { nombre: '' }, r = L.resumen(c, hoy());
    const pct = r.total ? Math.min(100, Math.round((r.pagado / r.total) * 100)) : 0;
    const abonos = (c.abonos || []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha) || b.nro - a.nro);
    let h = '<div class="cuenta-cols"><div>';
    if (c.articulos.length === 1 && c.articulos[0].tieneImg) h += `<img class="foto-grande" data-img="${esc(c.articulos[0].id)}" src="${PIXEL}" alt="">`;
    else if (c.articulos.length > 1) h += `<div class="tarjeta"><h2>Artículos (${c.articulos.length})</h2>${c.articulos.map((a) => `<div class="fila" style="padding:.35rem 0;flex-wrap:nowrap"><div class="mini">${a.tieneImg ? `<img data-img="${esc(a.id)}" src="${PIXEL}" alt="">` : '📦'}</div><div style="flex:1;min-width:0"><b>${esc(a.nombre)}</b>${a.cantidad > 1 ? ' × ' + a.cantidad : ''}</div>${a.precio ? `<div class="nota">${D(a.precio)} c/u</div>` : ''}</div>`).join('')}</div>`;
    h += `<div class="tarjeta"><div class="fila entre"><h2 style="margin:0">${esc(c.articulo)}</h2>${etiquetaEstado(r)}</div>
      <p class="nota" style="margin:.2rem 0"><a href="#" data-acc="ver-cliente" data-id="${esc(c.clienteId)}">📁 ${esc(cli.nombre)}</a> · ${esc(L.descFrecuencia(c))}${c.frecuencia === 'contado' ? '' : ' · ' + D(c.cuota) + ' por pago'}</p>
      ${c.detalle ? `<p class="nota" style="white-space:pre-wrap">${esc(c.detalle)}</p>` : ''}
      <div class="cifras"><div><small>Total</small><b>${D(r.total)}</b></div><div><small>Abonado</small><b>${D(r.pagado)}</b></div><div><small>Saldo</small><b>${D(r.saldo)}</b></div></div>
      <div class="barra"><i style="width:${pct}%"></i></div><p class="nota" style="margin:.3rem 0 0">${pct}% pagado</p>
      ${r.vencido > 0 ? `<p style="color:var(--rojo);font-weight:700;margin:.6rem 0 0">Atrasado: ${D(r.vencido)} (${r.diasAtraso} ${r.diasAtraso === 1 ? 'día' : 'días'})</p>` : ''}
      ${r.activa && r.proxima ? `<p style="margin:.4rem 0 0">Próximo pago: <b>${L.fechaCorta(r.proxima.fecha)}</b> · ${D(r.proxima.falta)}</p>` : ''}</div>`;
    h += `<div class="fila" style="margin-bottom:1rem">${r.saldo >= 0.005 ? '<button class="btn" data-acc="abonar" data-id="' + esc(c.id) + '">💵 Registrar abono</button>' : ''}<button class="btn sec" data-acc="estado-cuenta">📲 Estado de cuenta</button><button class="btn sec" data-acc="editar-cuenta">✏️ Editar</button></div>`;
    h += '</div><div>'; // segunda columna: abonos y calendario
    const verTodos = V.abonosAbiertos || abonos.length <= 1;
    h += `<div class="tarjeta"><div class="fila entre"><h2 style="margin:0">Abonos (${abonos.length})</h2>${abonos.length > 1 ? `<button class="btn chico sec" data-acc="alternar-abonos" aria-expanded="${verTodos}">${verTodos ? 'Ocultar anteriores ▴' : `Ver todos (${abonos.length}) ▾`}</button>` : ''}</div>`;
    if (!verTodos) h += '<p class="nota" style="margin:.5rem 0 0">Último abono</p>';
    h += abonos.length ? `<table class="lista">${(verTodos ? abonos : abonos.slice(0, 1)).map((a) => `<tr><td>${L.fechaCorta(a.fecha)}<div class="nota">Recibo ${a.nro}${a.nota ? ' · ' + esc(a.nota) : ''}</div></td><td class="der"><b>${D(a.monto)}</b></td>
      <td class="der"><button class="btn chico sec" data-acc="comprobante" data-id="${esc(a.id)}" aria-label="Comprobante">🧾</button> <button class="btn chico sec" data-acc="editar-abono" data-id="${esc(a.id)}" aria-label="Editar abono">✏️</button></td></tr>`).join('')}</table>` : '<p class="nota">Todavía no hay abonos.</p>';
    h += `</div><div class="tarjeta"><h2>Calendario de pagos</h2><table class="lista">${r.cuotas.map((q) => `<tr class="${q.estado}"><td>${q.n}. ${L.fechaCorta(q.fecha)}</td><td class="der">${D(q.monto)}</td>
      <td class="der estado">${{ pagada: '✓ Pagada', vencida: q.parcial ? 'Falta ' + D(q.falta) : 'Atrasada', hoy: q.parcial ? 'Hoy · falta ' + D(q.falta) : 'Hoy', pendiente: q.parcial ? 'Falta ' + D(q.falta) : '' }[q.estado]}</td></tr>`).join('')}</table></div>`;
    h += '</div></div>';
    h += `<div class="fila" style="justify-content:center"><button class="btn chico sec" data-acc="alternar-cuenta">${c.estado === 'cancelada' ? 'Reactivar' : 'Cancelar cuenta'}</button><button class="btn chico rojo" data-acc="borrar-cuenta">Eliminar</button></div>`;
    return h;
  }
  function vistaAjustes() {
    const cfg = S.config, modo = window.modoPanel.get();
    return `<div class="ajustes-grid"><div><div class="tarjeta"><h2>Mi negocio</h2>
      <label for="a-negocio">Nombre (sale en los comprobantes)</label><input type="text" id="a-negocio" maxlength="60" value="${esc(cfg.negocio)}">
      <label for="a-prefijo">Código de país para WhatsApp</label><input type="text" id="a-prefijo" inputmode="numeric" maxlength="4" value="${esc(cfg.prefijo)}">
      <p class="nota">Costa Rica es 506. Se agrega solo a los números de 8 dígitos.</p>
      <h2 style="margin-top:1rem">Recordatorio por correo</h2>
      <label class="chip"><input type="checkbox" id="a-rec" ${cfg.recordatorio.activo ? 'checked' : ''}> Recibir cada día el resumen de lo que corresponde cobrar</label>
      <label for="a-hora">Hora de envío (hora de Costa Rica)</label><input type="time" id="a-hora" value="${esc(cfg.recordatorio.hora)}">
      <p class="nota">Solo se envía si ese día hay algo atrasado o por cobrar. Llega a ${esc(S.cuenta.email)}.${S.correoActivo ? '' : ' <b>El envío de correos aún no está activado.</b>'}</p>
      <div class="fila" style="margin-top:.6rem"><button class="btn" data-acc="guardar-ajustes">Guardar</button><button class="btn sec" data-acc="correo-prueba">Enviar correo de prueba</button></div></div></div>
      <div><div class="tarjeta"><h2>Apariencia</h2><select id="a-modo"><option value="claro"${modo === 'claro' ? ' selected' : ''}>Claro</option><option value="oscuro"${modo === 'oscuro' ? ' selected' : ''}>Oscuro</option><option value="auto"${modo === 'auto' ? ' selected' : ''}>Automático (como el celular)</option></select></div>
      <div class="tarjeta"><h2>Respaldo</h2><p class="nota">Guardá una copia de todos tus clientes, cuentas, abonos y fotos. Hacela de vez en cuando.</p>
      <div class="fila"><button class="btn sec" data-acc="exportar">📤 Descargar respaldo</button><button class="btn sec" data-acc="importar">📥 Restaurar respaldo</button></div><input type="file" id="a-archivo" accept="application/json,.json" class="oculto"></div>
      <div class="tarjeta"><h2>Mi cuenta</h2><p class="nota">${esc(S.cuenta.email)}</p>
      <div class="fila"><button class="btn sec chico" data-acc="cambiar-clave">Cambiar contraseña</button><button class="btn sec chico" data-acc="cambiar-correo">Cambiar correo</button><button class="btn rojo chico" data-acc="salir">Cerrar sesión</button></div>
      <p class="nota" style="margin-top:.8rem"><b>Instalar en el celular:</b> en iPhone abrí esta página en Safari, tocá Compartir y “Agregar a pantalla de inicio”. En Android, menú ⋮ y “Instalar app”.</p></div></div></div>`;
  }

  /* ---------- ventanas ---------- */
  function modal(html) {
    const f = document.createElement('div');
    f.className = 'fondo-modal';
    f.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    f.addEventListener('click', (e) => { if (e.target === f || e.target.closest('[data-cerrar]')) f.remove(); });
    $('#modales').appendChild(f);
    const p = $('input:not([type=hidden]):not([type=file]),textarea', f); if (p && !('ontouchstart' in window)) p.focus();
    return f;
  }
  const errorEn = (f, t) => { $('.error', f).textContent = t || ''; };
  const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? Math.round(n * 100) / 100 : NaN; };

  function formCliente(id) {
    const c = id ? cliente(id) : null;
    const f = modal(`<h2>${c ? 'Editar cliente' : 'Nuevo cliente'}</h2><form>
      <label>Nombre</label><input type="text" id="k-nombre" maxlength="80" required value="${esc(c ? c.nombre : '')}">
      <label>WhatsApp / teléfono</label><input type="tel" id="k-tel" maxlength="30" placeholder="8888-1234" value="${esc(c ? c.telefono : '')}">
      <label>Notas (opcional)</label><textarea id="k-notas" maxlength="500">${esc(c ? c.notas : '')}</textarea>
      <p class="error"></p><div class="fila"><button class="btn" type="submit">Guardar</button><button class="btn sec" type="button" data-cerrar>Cancelar</button></div></form>`);
    $('form', f).addEventListener('submit', async (e) => {
      e.preventDefault();
      const nombre = $('#k-nombre', f).value.trim();
      if (nombre.length < 2) return errorEn(f, 'Escribí el nombre.');
      const d = { nombre, telefono: $('#k-tel', f).value.trim(), notas: $('#k-notas', f).value.trim() };
      if (c) Object.assign(c, d); else S.clientes.push(Object.assign({ id: nuevoId(), creado: Date.now() }, d));
      f.remove();
      if (c) render(); else ir('cliente', S.clientes[S.clientes.length - 1].id);
      await guardar();
    });
  }

  function formCuenta(clienteId, cuentaId) {
    const c = cuentaId ? cuenta(cuentaId) : null;
    const dias0 = c ? L.normalizarDias(c.diasMes) : [];
    let frec0 = c ? c.frecuencia : 'semanal';
    if (frec0 === 'dias') frec0 = dias0.length === 1 ? 'mensual' : dias0.length === 2 ? 'quincenal' : 'dias'; // días fijos de la versión anterior
    const dsem0 = c && c.frecuencia === 'semanal' && Number.isInteger(c.diaSemana) ? c.diaSemana : L.diaDeSemana(c ? c.primerPago : hoy());
    const diasTxt0 = c && dias0.length && c.frecuencia !== 'mensual' ? dias0.join(', ') : '15, 30';
    const diaM0 = c && dias0.length && (c.frecuencia === 'mensual' || (c.frecuencia === 'dias' && dias0.length === 1)) ? dias0[0] : parseInt((c ? c.primerPago : hoy()).slice(8, 10), 10);
    const opcionesFrec = Object.keys(FREC).filter((k) => k !== 'dias' || frec0 === 'dias');
    const nuevaArt = () => ({ id: nuevoId(), nombre: '', cantidad: 1, precio: 0, tieneImg: false, img: null, quitar: false });
    const arts = c ? c.articulos.map((a) => Object.assign({}, a, { img: null, quitar: false })) : [nuevaArt()];
    const sugs = {};
    let ultimo = c ? 'cuota' : 'n', totalTocado = false; // al editar, el monto de cada pago guardado manda
    const f = modal(`<h2>${c ? 'Editar cuenta' : 'Nueva cuenta'}</h2><form>
      <div id="c-arts"></div>
      <button type="button" class="btn chico sec" id="c-mas">+ Agregar otro artículo</button>
      <label>Detalle de la cuenta (opcional)</label><textarea id="c-det" maxlength="500" placeholder="Color, talla, modelo…">${esc(c ? c.detalle : '')}</textarea>
      <div class="dos"><div><label>Monto total (₡)</label><input type="number" id="c-total" inputmode="decimal" min="1" step="any" required value="${c ? c.total : ''}"></div>
      <div><label>Forma de pago</label><select id="c-frec">${opcionesFrec.map((k) => `<option value="${k}"${k === frec0 ? ' selected' : ''}>${FREC[k]}</option>`).join('')}</select></div></div>
      <p class="nota" id="c-suma" style="margin-bottom:.2rem"></p><button type="button" class="btn chico sec oculto" id="c-usar-suma">Usar la suma como monto total</button>
      <div id="c-caja-semanal"><label>Día de la semana en que paga</label><select id="c-dsem">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}"${d === dsem0 ? ' selected' : ''}>${L.DIAS_SEMANA[d][0].toUpperCase() + L.DIAS_SEMANA[d].slice(1)}</option>`).join('')}</select></div>
      <div id="c-caja-dias"><label>Días del mes en que paga</label>
        <input type="text" id="c-dias" inputmode="numeric" placeholder="15, 30" value="${esc(diasTxt0)}">
        <div class="fila" style="margin-top:.3rem"><button type="button" class="btn chico sec" data-dias="15, 30">15 y 30</button><button type="button" class="btn chico sec" data-dias="1, 16">1 y 16</button><button type="button" class="btn chico sec" data-dias="5, 20">5 y 20</button><button type="button" class="btn chico sec" data-dias="10, 25">10 y 25</button></div>
        <p class="nota">Quincenal son dos fechas al mes. Si un mes no tiene ese día (30 en febrero), se paga el último día del mes.</p></div>
      <div id="c-caja-mensual"><label>Día del mes en que paga</label>
        <input type="number" id="c-dia-m" inputmode="numeric" min="1" max="31" value="${diaM0}">
        <div class="fila" style="margin-top:.3rem"><button type="button" class="btn chico sec" data-dia-m="1">Día 1</button><button type="button" class="btn chico sec" data-dia-m="15">Día 15</button><button type="button" class="btn chico sec" data-dia-m="30">Día 30</button></div></div>
      <label id="c-primer-et">Contar desde</label><input type="date" id="c-primer" required value="${c ? c.primerPago : hoy()}">
      <div class="dos" id="c-caja-n"><div><label>Cantidad de pagos</label><input type="number" id="c-n" inputmode="numeric" min="1" max="${L.MAX_PAGOS}" value="${c ? L.numPagos(c.total, c.cuota) : ''}"></div>
      <div><label>Monto de cada pago (₡)</label><input type="number" id="c-cuota" inputmode="decimal" min="1" step="any" value="${c ? c.cuota : ''}"></div></div>
      <p class="nota" id="c-calc"></p><p class="error"></p>
      <div class="fila"><button class="btn" type="submit">Guardar</button><button class="btn sec" type="button" data-cerrar>Cancelar</button></div></form>`);
    const q = (sel) => $(sel, f);
    const lista = q('#c-arts');
    const hayFoto = (a) => a.img || (a.tieneImg && !a.quitar);

    /* --- artículos --- */
    function filaHtml(a, i) {
      return `<div class="art tarjeta" data-i="${i}" style="padding:.7rem">
        <div class="fila" style="flex-wrap:nowrap"><div class="mini" data-prev></div>
          <input type="text" class="a-nom" maxlength="120" placeholder="Artículo, ej: Perfume Dior" value="${esc(a.nombre)}" style="flex:1" aria-label="Artículo ${i + 1}">
          ${arts.length > 1 ? '<button type="button" class="btn chico rojo a-del" aria-label="Quitar este artículo">✕</button>' : ''}</div>
        <div class="dos"><div><label>Cantidad</label><input type="number" class="a-cant" inputmode="numeric" min="1" max="999" value="${a.cantidad}"></div>
        <div><label>Precio c/u (opcional)</label><input type="number" class="a-precio" inputmode="decimal" min="0" step="any" value="${a.precio || ''}"></div></div>
        <div class="fila" style="margin-top:.5rem"><button type="button" class="btn chico sec a-subir">📷 Foto</button><button type="button" class="btn chico sec a-buscar">🔎 Buscar imagen</button><button type="button" class="btn chico rojo a-quitar">Quitar foto</button></div>
        <input type="file" class="a-file oculto" accept="image/*">
        <div class="a-sug oculto"><div class="sugerencias"></div><p class="nota">Tocá una foto para usarla. Fotos de <span class="a-fuente">internet</span>.</p></div></div>`;
    }
    function prevFila(i) {
      const fila = $$('.art', lista)[i], a = arts[i], p = $('[data-prev]', fila);
      if (a.img) p.innerHTML = `<img src="${a.img}" alt="">`;
      else if (a.tieneImg && !a.quitar) { p.innerHTML = `<img data-img="${esc(a.id)}" src="${PIXEL}" alt="">`; pintarImgs(p); }
      else p.textContent = '📦';
      $('.a-quitar', fila).classList.toggle('oculto', !hayFoto(a));
    }
    function dibujarArts() { lista.innerHTML = arts.map(filaHtml).join(''); arts.forEach((a, i) => prevFila(i)); }
    const activas = () => arts.filter((a) => a.nombre.trim() || a.precio > 0);
    function sumaPrecios() { return arts.reduce((t, a) => t + (a.precio > 0 ? a.precio * a.cantidad : 0), 0); }
    /* Con el precio de cada artículo, el monto total se suma solo (cantidad × precio) hasta que la vendedora lo escriba a mano. */
    function actualizarSuma(cambio) {
      const lista2 = activas(), t = Math.round(sumaPrecios() * 100) / 100;
      const todos = lista2.length > 0 && lista2.every((a) => a.precio > 0);
      const nota = q('#c-suma'), usar = q('#c-usar-suma');
      usar.classList.add('oculto');
      if (todos) {
        nota.textContent = `Suma de los artículos: ${D(t)}`;
        if (cambio && !totalTocado) { q('#c-total').value = t; recalcular(); }
        else if (num(q('#c-total').value) !== t) usar.classList.remove('oculto');
      } else nota.textContent = lista2.length > 1 ? 'Escribí el precio de cada artículo y el monto total se suma solo.' : '';
    }
    async function buscar(i, auto) {
      const a = arts[i], fila = $$('.art', lista)[i], texto = a.nombre.trim();
      if (!S.imagenesActivas) { if (!auto) aviso('La búsqueda de fotos todavía no está activada. Podés subir una foto con 📷.', true); return; }
      if (texto.length < 3) { if (!auto) aviso('Escribí primero el nombre del artículo.', true); return; }
      try {
        const r = await api('GET', 'imagenes?q=' + encodeURIComponent(texto));
        const caja = $('.a-sug', fila);
        if (!r.fotos.length) { caja.classList.add('oculto'); if (!auto) aviso('No encontré fotos para “' + texto + '”. Probá con otra palabra o subí una foto.'); return; }
        sugs[a.id] = r.fotos;
        $('.sugerencias', caja).innerHTML = r.fotos.map((p, k) => `<button type="button" data-k="${k}"><img src="${esc(p.thumb)}" alt="Sugerencia ${k + 1}"></button>`).join('');
        $('.a-fuente', caja).textContent = r.fuente || 'internet';
        caja.classList.remove('oculto');
      } catch (e) { if (!auto) aviso(e.message, true); }
    }
    async function elegirSugerencia(i, k) {
      const a = arts[i], fila = $$('.art', lista)[i];
      try {
        const resp = await fetch('/api/imagen-remota', { method: 'POST', headers: { authorization: 'Bearer ' + S.sesion, 'content-type': 'application/json' }, body: JSON.stringify({ url: sugs[a.id][k].url }) });
        if (!resp.ok) throw new Error('No se pudo bajar la foto.');
        a.img = await reducirImagen(await resp.blob()); a.quitar = false; prevFila(i); $('.a-sug', fila).classList.add('oculto');
      } catch (err) { errorEn(f, err.message); }
    }
    lista.addEventListener('input', (e) => {
      const fila = e.target.closest('.art'); if (!fila) return;
      const a = arts[+fila.dataset.i];
      if (e.target.classList.contains('a-nom')) a.nombre = e.target.value;
      else if (e.target.classList.contains('a-cant')) a.cantidad = Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1));
      else if (e.target.classList.contains('a-precio')) a.precio = num(e.target.value) > 0 ? num(e.target.value) : 0;
      actualizarSuma(true);
    });
    lista.addEventListener('change', async (e) => {
      const fila = e.target.closest('.art'); if (!fila) return;
      const i = +fila.dataset.i, a = arts[i];
      if (e.target.classList.contains('a-nom') && !hayFoto(a)) buscar(i, true); // al terminar de escribir el artículo, intenta sugerir fotos
      if (e.target.classList.contains('a-file') && e.target.files[0]) {
        try { a.img = await reducirImagen(e.target.files[0]); a.quitar = false; prevFila(i); } catch (err) { errorEn(f, err.message); }
        e.target.value = '';
      }
    });
    lista.addEventListener('click', (e) => {
      const fila = e.target.closest('.art'); if (!fila) return;
      const i = +fila.dataset.i, a = arts[i], t = e.target;
      if (t.closest('.a-subir')) $('.a-file', fila).click();
      else if (t.closest('.a-buscar')) buscar(i, false);
      else if (t.closest('.a-quitar')) { a.img = null; a.quitar = true; prevFila(i); }
      else if (t.closest('.a-del')) { arts.splice(i, 1); dibujarArts(); actualizarSuma(true); }
      else if (t.closest('[data-k]')) elegirSugerencia(i, +t.closest('[data-k]').dataset.k);
    });
    q('#c-mas').addEventListener('click', () => {
      if (arts.length >= 20) return aviso('Máximo 20 artículos por cuenta.', true);
      arts.push(nuevaArt()); dibujarArts(); actualizarSuma(true); const n = $$('.a-nom', lista); n[n.length - 1].focus();
    });
    dibujarArts();

    /* --- pagos --- */
    const diasElegidos = () => L.normalizarDias(q('#c-dias').value.split(/[^0-9]+/).filter(Boolean));
    function paramsPago() {
      const frecuencia = q('#c-frec').value;
      return { frecuencia,
        diasMes: frecuencia === 'quincenal' || frecuencia === 'dias' ? diasElegidos() : frecuencia === 'mensual' ? L.normalizarDias([q('#c-dia-m').value]) : [],
        diaSemana: frecuencia === 'semanal' ? parseInt(q('#c-dsem').value, 10) : null };
    }
    function errorPago(p) {
      if (p.frecuencia === 'quincenal' && p.diasMes.length !== 2) return 'Escribí los dos días del mes en que paga, por ejemplo 15, 30.';
      if (p.frecuencia === 'dias' && !p.diasMes.length) return 'Escribí los días del mes en que paga, por ejemplo 15, 30.';
      if (p.frecuencia === 'mensual' && p.diasMes.length !== 1) return 'Escribí el día del mes en que paga (del 1 al 31).';
      return '';
    }
    function recalcular(origen) {
      const total = num(q('#c-total').value), p = paramsPago(), contado = p.frecuencia === 'contado';
      if (origen === 'n') ultimo = 'n'; else if (origen === 'cuota') ultimo = 'cuota';
      if (total > 0 && !contado) {
        if (ultimo === 'cuota') { const cu = num(q('#c-cuota').value); if (cu > 0) q('#c-n').value = L.numPagos(total, cu); }
        else { const n = parseInt(q('#c-n').value, 10); if (n > 0) q('#c-cuota').value = L.cuotaPorPagos(total, n); }
      }
      const cu = contado ? total : num(q('#c-cuota').value), primer = q('#c-primer').value;
      const n = L.numPagos(total, cu);
      q('#c-caja-n').classList.toggle('oculto', contado);
      q('#c-caja-semanal').classList.toggle('oculto', p.frecuencia !== 'semanal');
      q('#c-caja-dias').classList.toggle('oculto', p.frecuencia !== 'quincenal' && p.frecuencia !== 'dias');
      q('#c-caja-mensual').classList.toggle('oculto', p.frecuencia !== 'mensual');
      q('#c-primer-et').textContent = contado ? 'Fecha del pago' : 'Contar desde (el primer pago cae en el primer día elegido a partir de esta fecha)';
      const err = errorPago(p);
      const cal = !err && n > 0 && L.esFecha(primer) ? L.calendario(Object.assign({ total, cuota: cu, primerPago: primer }, p)) : [];
      if (err) q('#c-calc').textContent = err;
      else if (contado && total > 0 && L.esFecha(primer)) q('#c-calc').textContent = `1 pago de ${D(total)} el ${L.fechaCorta(primer)}`;
      else if (cal.length) q('#c-calc').textContent = `${n} ${n === 1 ? 'pago' : 'pagos'} de ${D(cu)}${n > 1 ? ' (el último ' + D(cal[n - 1].monto) + ')' : ''} · del ${L.fechaCorta(cal[0].fecha)} al ${L.fechaCorta(cal[cal.length - 1].fecha)}`;
      else q('#c-calc').textContent = '';
    }
    q('#c-total').addEventListener('input', () => { totalTocado = true; recalcular(); actualizarSuma(false); });
    q('#c-usar-suma').addEventListener('click', () => { totalTocado = false; actualizarSuma(true); });
    q('#c-n').addEventListener('input', () => recalcular('n'));
    q('#c-cuota').addEventListener('input', () => recalcular('cuota'));
    q('#c-primer').addEventListener('input', () => recalcular());
    q('#c-frec').addEventListener('change', () => recalcular());
    q('#c-dsem').addEventListener('change', () => recalcular());
    q('#c-dias').addEventListener('input', () => recalcular());
    q('#c-dia-m').addEventListener('input', () => recalcular());
    q('#c-caja-dias').addEventListener('click', (e) => { const b = e.target.closest('[data-dias]'); if (b) { q('#c-dias').value = b.dataset.dias; recalcular(); } });
    q('#c-caja-mensual').addEventListener('click', (e) => { const b = e.target.closest('[data-dia-m]'); if (b) { q('#c-dia-m').value = b.dataset.diaM; recalcular(); } });
    recalcular(); actualizarSuma(false);

    $('form', f).addEventListener('submit', async (e) => {
      e.preventDefault();
      const total = num(q('#c-total').value), primer = q('#c-primer').value, pp = paramsPago();
      const cu = pp.frecuencia === 'contado' ? total : num(q('#c-cuota').value);
      const con = arts.filter((a) => a.nombre.trim());
      if (!con.length) return errorEn(f, 'Escribí el nombre del artículo.');
      if (!(total > 0)) return errorEn(f, 'Escribí el monto total.');
      if (!(cu > 0)) return errorEn(f, 'Escribí la cantidad de pagos o el monto de cada pago.');
      if (!L.esFecha(primer)) return errorEn(f, pp.frecuencia === 'contado' ? 'Elegí la fecha del pago.' : 'Elegí desde qué fecha se cuenta.');
      if (L.numPagos(total, cu) > L.MAX_PAGOS) return errorEn(f, 'Son demasiados pagos (máximo ' + L.MAX_PAGOS + ').');
      if (errorPago(pp)) return errorEn(f, errorPago(pp));
      const articulos = con.map((a) => ({ id: a.id, nombre: a.nombre.trim(), cantidad: a.cantidad, precio: a.precio, tieneImg: !!hayFoto(a) }));
      const d = { articulos, detalle: q('#c-det').value.trim(), total, cuota: cu, frecuencia: pp.frecuencia, diasMes: pp.diasMes, diaSemana: pp.diaSemana, primerPago: primer };
      let x = c;
      if (c) Object.assign(c, d);
      else { x = Object.assign({ id: nuevoId(), clienteId, estado: 'activa', creada: Date.now(), abonos: [] }, d); S.cuentas.push(x); }
      L.normalizarCuenta(x);
      for (const a of con) { if (a.img) imgs.set(a.id, a.img); else if (a.quitar) imgs.delete(a.id); }
      f.remove();
      if (c) render(); else ir('cuenta', clienteId, x.id);
      if (await guardar()) {
        for (const a of con) {
          try {
            if (a.img) await api('PUT', 'img/' + a.id, { data: a.img });
            else if (a.quitar && a.tieneImg) await api('DELETE', 'img/' + a.id);
          } catch (err) { aviso('La cuenta se guardó, pero no una foto: ' + err.message, true); }
        }
      }
    });
  }

  function formAbono(cuentaId, abonoId) {
    const c = cuenta(cuentaId), a = abonoId ? c.abonos.find((x) => x.id === abonoId) : null;
    const r = L.resumen(c, hoy());
    const tope = r.saldo + (a ? a.monto : 0);
    const sugerido = a ? a.monto : (r.proxima ? r.proxima.falta : r.saldo);
    const f = modal(`<h2>${a ? 'Editar abono' : 'Registrar abono'}</h2><p class="nota" style="margin-top:0">${esc(c.articulo)} · saldo ${D(r.saldo)}</p><form>
      <label>Monto del abono (₡)</label><input type="number" id="b-monto" inputmode="decimal" min="0.01" step="any" required value="${sugerido || ''}">
      <label>Fecha</label><input type="date" id="b-fecha" required value="${a ? a.fecha : hoy()}">
      <label>Nota (opcional)</label><input type="text" id="b-nota" maxlength="200" placeholder="Efectivo, SINPE…" value="${esc(a ? a.nota : '')}">
      <p class="error"></p><div class="fila"><button class="btn" type="submit">Guardar abono</button><button class="btn sec" type="button" data-cerrar>Cancelar</button>${a ? '<button class="btn rojo" type="button" id="b-borrar">Eliminar</button>' : ''}</div></form>`);
    $('form', f).addEventListener('submit', async (e) => {
      e.preventDefault();
      const monto = num($('#b-monto', f).value), fecha = $('#b-fecha', f).value;
      if (!(monto > 0)) return errorEn(f, 'Escribí el monto del abono.');
      if (monto > tope + 0.005) return errorEn(f, `El abono no puede ser mayor al saldo (${D(tope)}).`);
      if (!L.esFecha(fecha)) return errorEn(f, 'Elegí la fecha.');
      let ab = a;
      if (a) Object.assign(a, { monto, fecha, nota: $('#b-nota', f).value.trim() });
      else { ab = { id: nuevoId(), nro: c.abonos.reduce((m, x) => Math.max(m, x.nro), 0) + 1, fecha, monto, nota: $('#b-nota', f).value.trim() }; c.abonos.push(ab); }
      f.remove(); render();
      if (!a) comprobante(c.id, ab.id);
      await guardar();
    });
    if (a) $('#b-borrar', f).addEventListener('click', async () => {
      if (!confirm(`¿Eliminar el abono de ${D(a.monto)} del ${L.fechaCorta(a.fecha)}? El saldo vuelve a subir.`)) return;
      c.abonos = c.abonos.filter((x) => x.id !== a.id); f.remove(); render(); await guardar();
    });
  }

  /* ---------- comprobante ---------- */
  function dibujarComprobante(cli, c, a) {
    const r = L.resumen(c, hoy());
    const cv = document.createElement('canvas'); cv.width = 720; cv.height = 860;
    const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 720, 860);
    x.fillStyle = '#2b2b2b'; x.fillRect(0, 0, 720, 150);
    x.fillStyle = '#fff'; x.font = 'bold 34px system-ui,Arial'; x.fillText(S.config.negocio || 'Comprobante', 40, 66);
    x.font = '24px system-ui,Arial'; x.fillText('COMPROBANTE DE ABONO · Recibo N° ' + a.nro, 40, 110);
    const fila = (y, k, v, grande) => { x.fillStyle = '#6b6b6b'; x.font = '22px system-ui,Arial'; x.fillText(k, 40, y); x.fillStyle = '#222'; x.font = (grande ? 'bold 40px' : 'bold 26px') + ' system-ui,Arial'; x.textAlign = 'right'; x.fillText(v, 680, y + (grande ? 6 : 0)); x.textAlign = 'left'; };
    const recorta = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
    fila(210, 'Cliente', recorta(cli.nombre, 28)); fila(262, c.articulos.length > 1 ? 'Artículos' : 'Artículo', recorta(c.articulo, 34)); fila(314, 'Fecha del abono', L.fechaCorta(a.fecha));
    x.fillStyle = '#f0f0f0'; x.fillRect(30, 350, 660, 110); fila(420, 'ABONO RECIBIDO', D(a.monto), true);
    fila(520, 'Total de la cuenta', D(r.total)); fila(572, 'Total abonado', D(r.pagado));
    x.fillStyle = '#222'; x.fillRect(30, 600, 660, 2); fila(660, 'SALDO PENDIENTE', D(r.saldo), true);
    if (r.saldo < 0.005) { x.fillStyle = '#2b8a3e'; x.font = 'bold 28px system-ui,Arial'; x.textAlign = 'center'; x.fillText('¡Cuenta cancelada en su totalidad!', 360, 735); x.textAlign = 'left'; }
    else if (r.proxima) fila(730, 'Próximo pago', L.fechaCorta(r.proxima.fecha) + ' · ' + D(r.proxima.falta));
    x.fillStyle = '#6b6b6b'; x.font = '22px system-ui,Arial'; x.textAlign = 'center'; x.fillText('¡Gracias por su pago!', 360, 810); x.textAlign = 'left';
    return cv;
  }
  async function entregarArchivo(blob, nombre, tipo) {
    const file = new File([blob], nombre, { type: tipo });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    aviso('Archivo descargado.');
  }
  function comprobante(cuentaId, abonoId) {
    const c = cuenta(cuentaId), a = c.abonos.find((x) => x.id === abonoId), cli = cliente(c.clienteId);
    const texto = L.textoComprobante(S.config.negocio, cli, c, a, hoy());
    const url = L.enlaceWa(cli.telefono, S.config.prefijo, texto);
    const tiene = !!L.telefonoWa(cli.telefono, S.config.prefijo);
    const f = modal(`<h2>🧾 Comprobante de abono</h2><pre style="white-space:pre-wrap;font:inherit;background:var(--acento-claro);border-radius:10px;padding:.7rem;margin:.3rem 0">${esc(texto)}</pre>
      <a class="btn verde ancho" href="${esc(url)}" target="_blank" rel="noopener">💬 Enviar por WhatsApp</a>
      <p class="nota" style="margin:.3rem 0 .6rem">${tiene ? 'Se abre WhatsApp con el mensaje listo para ' + esc(cli.nombre) + '. Solo tocá enviar.' : 'Este cliente no tiene teléfono guardado: WhatsApp te deja elegir el contacto.'}</p>
      <button class="btn sec ancho" id="k-img" style="margin-bottom:.5rem">🖼️ Compartir como imagen</button><button class="btn sec ancho" data-cerrar>Cerrar</button>`);
    $('#k-img', f).addEventListener('click', async () => {
      try { const cv = dibujarComprobante(cli, c, a); const blob = await new Promise((ok) => cv.toBlob(ok, 'image/png')); await entregarArchivo(blob, `comprobante-${a.nro}.png`, 'image/png'); }
      catch (e) { aviso('No se pudo crear la imagen: ' + e.message, true); }
    });
  }
  function estadoCuenta(c) {
    const cli = cliente(c.clienteId);
    const texto = L.textoEstado(S.config.negocio, cli, c, hoy());
    const url = L.enlaceWa(cli.telefono, S.config.prefijo, texto);
    modal(`<h2>📲 Estado de cuenta</h2><pre style="white-space:pre-wrap;font:inherit;background:var(--acento-claro);border-radius:10px;padding:.7rem;margin:.3rem 0">${esc(texto)}</pre>
      <a class="btn verde ancho" href="${esc(url)}" target="_blank" rel="noopener" style="margin-bottom:.5rem">💬 Enviar por WhatsApp</a><button class="btn sec ancho" data-cerrar>Cerrar</button>`);
  }

  /* ---------- ajustes ---------- */
  function guardarAjustes() {
    const neg = $('#a-negocio').value.trim(), pre = $('#a-prefijo').value.replace(/\D/g, '') || '506', hora = $('#a-hora').value;
    S.config.negocio = neg; S.config.prefijo = pre;
    S.config.recordatorio = { activo: $('#a-rec').checked, hora: /^\d\d:\d\d$/.test(hora) ? hora : '07:30' };
    return guardar().then((ok) => { if (ok) aviso('Ajustes guardados.'); return ok; });
  }
  async function exportar() {
    aviso('Preparando el respaldo…');
    const imagenes = {};
    for (const c of S.cuentas) for (const a of c.articulos) if (a.tieneImg) { const d = await cargarImg(a.id); if (d) imagenes[a.id] = d; }
    const datos = { app: 'cuentas-clientes', version: 1, fecha: new Date().toISOString(), config: S.config, clientes: S.clientes, cuentas: S.cuentas, imagenes };
    await entregarArchivo(new Blob([JSON.stringify(datos)], { type: 'application/json' }), `cuentas-respaldo-${hoy()}.json`, 'application/json');
  }
  async function importar(file) {
    let d;
    try { d = JSON.parse(await file.text()); } catch (e) { return aviso('Ese archivo no es un respaldo válido.', true); }
    if (!d || d.app !== 'cuentas-clientes' || !Array.isArray(d.clientes) || !Array.isArray(d.cuentas)) return aviso('Ese archivo no es un respaldo de esta app.', true);
    if (!confirm(`Se van a REEMPLAZAR tus datos actuales por el respaldo (${d.clientes.length} clientes, ${d.cuentas.length} cuentas). ¿Continuar?`)) return;
    S.clientes = d.clientes; S.cuentas = d.cuentas.map(L.normalizarCuenta);
    if (d.config && typeof d.config === 'object') S.config = Object.assign({}, S.config, d.config, { recordatorio: Object.assign({}, S.config.recordatorio, d.config.recordatorio) });
    imgs.clear(); render();
    if (!(await guardar())) return;
    let mal = 0;
    for (const c of S.cuentas) for (const a of c.articulos) {
      const im = d.imagenes && d.imagenes[a.id];
      if (a.tieneImg && im) { try { await api('PUT', 'img/' + a.id, { data: im }); imgs.set(a.id, im); } catch (e) { mal++; } }
    }
    render(); aviso(mal ? `Respaldo restaurado, pero ${mal} fotos no se pudieron subir.` : 'Respaldo restaurado.', !!mal);
  }
  function formClave() {
    const f = modal(`<h2>Cambiar contraseña</h2><form><label>Contraseña actual</label><input type="password" id="p-actual" autocomplete="current-password" required>
      <label>Contraseña nueva (mínimo 8)</label><input type="password" id="p-nueva" autocomplete="new-password" minlength="8" required><p class="error"></p>
      <div class="fila"><button class="btn" type="submit">Cambiar</button><button class="btn sec" type="button" data-cerrar>Cancelar</button></div></form>`);
    window.verClave && window.verClave(f);
    $('form', f).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('POST', 'cuenta/clave', { actual: $('#p-actual', f).value, nueva: $('#p-nueva', f).value }); f.remove(); aviso('Contraseña cambiada.'); } catch (err) { errorEn(f, err.message); }
    });
  }
  function formCorreo() {
    const f = modal(`<h2>Cambiar correo</h2><form><label>Correo nuevo</label><input type="email" id="m-email" required>
      <label>Tu contraseña</label><input type="password" id="m-clave" autocomplete="current-password" required><p class="error"></p>
      <div class="fila"><button class="btn" type="submit">Cambiar</button><button class="btn sec" type="button" data-cerrar>Cancelar</button></div></form>`);
    $('form', f).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { const r = await api('POST', 'cuenta/correo', { email: $('#m-email', f).value, clave: $('#m-clave', f).value }); S.cuenta.email = r.email; f.remove(); render(); aviso('Correo cambiado.'); } catch (err) { errorEn(f, err.message); }
    });
  }

  /* ---------- acciones de los botones ---------- */
  const acciones = {
    'ir-clientes': () => ir('clientes'),
    'nuevo-cliente': () => formCliente(),
    'editar-cliente': () => formCliente(V.clienteId),
    'ver-cliente': (el) => ir('cliente', el.dataset.id),
    'borrar-cliente': () => {
      const c = cliente(V.clienteId), n = cuentasDe(c.id).length;
      if (n) { const t = prompt(`${c.nombre} tiene ${n} ${n === 1 ? 'cuenta' : 'cuentas'} con sus abonos. Todo se borra para siempre.\nPara confirmar escribí BORRAR:`); if (t == null) return; if (t.trim().toUpperCase() !== 'BORRAR') return aviso('No se borró nada.', true); }
      else if (!confirm(`¿Eliminar a ${c.nombre}?`)) return;
      S.cuentas.forEach((x) => { if (x.clienteId === c.id) x.articulos.forEach((a) => imgs.delete(a.id)); });
      S.cuentas = S.cuentas.filter((x) => x.clienteId !== c.id); S.clientes = S.clientes.filter((x) => x.id !== c.id);
      ir('clientes'); guardar();
    },
    'nueva-cuenta': () => formCuenta(V.clienteId),
    'ver-cuenta': (el) => { const c = cuenta(el.dataset.id); ir('cuenta', c.clienteId, c.id); },
    'editar-cuenta': () => formCuenta(null, V.cuentaId),
    'alternar-cuenta': () => {
      const c = cuenta(V.cuentaId);
      if (c.estado !== 'cancelada' && !confirm('¿Cancelar esta cuenta? Deja de aparecer en los cobros. Los abonos quedan guardados.')) return;
      c.estado = c.estado === 'cancelada' ? 'activa' : 'cancelada'; render(); guardar();
    },
    'borrar-cuenta': () => {
      const c = cuenta(V.cuentaId);
      if (!confirm(`¿Eliminar la cuenta “${c.articulo}” con sus ${c.abonos.length} abonos? No se puede deshacer.`)) return;
      S.cuentas = S.cuentas.filter((x) => x.id !== c.id); c.articulos.forEach((a) => imgs.delete(a.id)); ir('cliente', c.clienteId); guardar();
    },
    abonar: (el) => { const c = cuenta(el.dataset.id); if (L.resumen(c, hoy()).saldo < 0.005) return aviso('Esta cuenta ya está pagada.'); formAbono(c.id); },
    'alternar-abonos': () => { V.abonosAbiertos = !V.abonosAbiertos; render(); },
    'editar-abono': (el) => formAbono(V.cuentaId, el.dataset.id),
    comprobante: (el) => comprobante(V.cuentaId, el.dataset.id),
    'estado-cuenta': () => estadoCuenta(cuenta(V.cuentaId)),
    'guardar-ajustes': () => guardarAjustes(),
    'correo-prueba': async (el) => {
      await guardarAjustes(); el.disabled = true;
      try { const r = await api('POST', 'cuenta/recordatorio-prueba', {}); aviso('Correo de prueba enviado a ' + r.correo + '.'); } catch (e) { aviso(e.message, true); }
      el.disabled = false;
    },
    exportar: () => exportar(),
    importar: () => $('#a-archivo').click(),
    'cambiar-clave': () => formClave(),
    'cambiar-correo': () => formCorreo(),
    salir: async () => { try { await api('POST', 'auth/salir', {}); } catch (e) { /* sin conexión: se sale igual */ } cerrarLocal(); },
  };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-acc]');
    if (el && cont().contains(el) && acciones[el.dataset.acc]) { e.preventDefault(); acciones[el.dataset.acc](el); }
  });
  document.addEventListener('input', (e) => { if (e.target.id === 'buscar') { V.buscar = e.target.value; $('#lista-clientes').innerHTML = listaClientes(); } });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'a-modo') window.modoPanel.set(e.target.value);
    if (e.target.id === 'a-archivo' && e.target.files[0]) { importar(e.target.files[0]); e.target.value = ''; }
  });
  $('#nav').addEventListener('click', (e) => { const b = e.target.closest('button[data-vista]'); if (b) { if (b.dataset.vista === 'clientes') V.buscar = ''; ir(b.dataset.vista); } });
  $('#btn-atras').addEventListener('click', () => { if (V.vista === 'cuenta') ir('cliente', cuenta(V.cuentaId).clienteId); else ir('clientes'); });

  /* ---------- entrada ---------- */
  function mostrarLogin(form) {
    $('#app').classList.add('oculto'); $('#login').classList.remove('oculto');
    $$('#login form').forEach((f) => f.classList.toggle('oculto', f.id !== form));
  }
  function cerrarLocal() {
    S.sesion = null; try { localStorage.removeItem(CLAVE_SES); } catch (e) { /* sin almacenamiento */ }
    S.clientes = []; S.cuentas = []; imgs.clear(); $('#modales').innerHTML = '';
    mostrarLogin('f-entrar');
  }
  function entrar(sesion) {
    S.sesion = sesion; try { localStorage.setItem(CLAVE_SES, sesion); } catch (e) { /* sin almacenamiento */ }
    return cargar().then(() => { $('#login').classList.add('oculto'); $('#app').classList.remove('oculto'); V.vista = 'hoy'; render(); });
  }
  async function cargar() {
    const d = await api('GET', 'datos');
    S.cuenta = d.cuenta; S.correoActivo = d.correoActivo; S.imagenesActivas = d.imagenesActivas; S.rev = d.rev || 0;
    if (d.vacio) { S.clientes = []; S.cuentas = []; S.config = { negocio: d.cuenta.nombre, prefijo: '506', recordatorio: { activo: true, hora: '07:30' } }; }
    else { S.clientes = d.clientes; S.cuentas = d.cuentas.map(L.normalizarCuenta); S.config = d.config; }
    estado('');
  }
  function formularioAuth(id, fn) {
    const f = $('#' + id);
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const er = $('.error', f); er.textContent = ''; const b = $('button[type=submit]', f); b.disabled = true;
      try { await fn(); } catch (err) { er.textContent = err.message; }
      b.disabled = false;
    });
  }
  $$('#login [data-ir]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); mostrarLogin(a.dataset.ir); }));
  formularioAuth('f-entrar', async () => { const r = await api('POST', 'auth/login', { email: $('#e-email').value, clave: $('#e-clave').value }); await entrar(r.sesion); });
  formularioAuth('f-crear', async () => { const r = await api('POST', 'auth/registro', { codigo: $('#r-codigo').value, nombre: $('#r-nombre').value, email: $('#r-email').value, clave: $('#r-clave').value }); await entrar(r.sesion); });
  formularioAuth('f-olvido', async () => {
    const r = await api('POST', 'auth/olvido', { email: $('#o-email').value });
    $('.error', $('#f-olvido')).textContent = r.sinCorreo ? 'El envío de correos no está activado. Pedile a la administradora un enlace para cambiar tu contraseña.' : 'Si el correo existe, te mandamos un enlace. Revisá también el spam.';
  });
  formularioAuth('f-reset', async () => {
    const token = new URLSearchParams(location.search).get('reset');
    const r = await api('POST', 'auth/restablecer', { token, clave: $('#n-clave').value });
    history.replaceState(null, '', '/'); await entrar(r.sesion);
  });

  (async function iniciar() {
    if (new URLSearchParams(location.search).get('reset')) return mostrarLogin('f-reset');
    let ses = null; try { ses = localStorage.getItem(CLAVE_SES); } catch (e) { /* sin almacenamiento */ }
    if (!ses) return mostrarLogin('f-entrar');
    try { await entrar(ses); } catch (e) {
      if (S.sesion) { // falló por red u otro motivo: la sesión sigue guardada
        mostrarLogin('f-entrar'); $('.error', $('#f-entrar')).textContent = 'No se pudo cargar: ' + e.message + ' Probá de nuevo entrando con tu contraseña.';
      }
    }
  })();

  window.__app = { S, V, api, render, ir, dibujarComprobante, cliente, cuenta };
})();

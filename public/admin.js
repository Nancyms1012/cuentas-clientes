'use strict';
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let clave = ''; try { clave = sessionStorage.getItem('cuentas_admin') || ''; } catch (e) { /* sin almacenamiento */ }
  const creados = [];

  async function api(metodo, ruta, cuerpo) {
    const r = await fetch('/api/admin/' + ruta, { method: metodo, headers: Object.assign({ 'x-clave': clave }, cuerpo ? { 'content-type': 'application/json' } : {}), body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    let j = {}; try { j = await r.json(); } catch (e) { /* sin cuerpo */ }
    if (!r.ok) { const e = new Error(j.error || 'Error ' + r.status); e.status = r.status; throw e; }
    return j;
  }
  function aviso(t, mal) { const e = $('#a-aviso'); e.textContent = t; e.className = 'toast' + (mal ? ' mal' : ''); setTimeout(() => e.classList.add('oculto'), mal ? 8000 : 3000); }
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
  const fecha = (ms) => new Date(ms).toLocaleDateString('es-CR');

  async function cargar() {
    const e = await api('GET', 'estado' + (creados.length ? '?codigos=' + creados.join(',') : ''));
    $('#a-login').classList.add('oculto'); $('#a-app').classList.remove('oculto');
    $('#inv-lista').innerHTML = e.invitaciones.length ? e.invitaciones.map((i) => `<div class="fila entre" style="padding:.3rem 0;border-bottom:1px solid var(--borde)"><span><code>${esc(i.codigo)}</code> ${esc(i.nota)}</span><button class="btn chico rojo" data-anular="${esc(i.codigo)}">Anular</button></div>`).join('') : '<p class="nota">No hay códigos sin usar.</p>';
    $('#u-lista').innerHTML = e.usuarios.length ? e.usuarios.map((u) => `<div style="padding:.5rem 0;border-bottom:1px solid var(--borde)"><b>${esc(u.nombre)}</b> ${u.estado !== 'activo' ? `<span class="etiqueta rojo">${esc(u.estado)}</span>` : ''}
      <div class="nota">${esc(u.email)} · ${u.clientes} clientes · ${u.cuentas} cuentas · desde ${fecha(u.creado)}</div>
      <div class="fila" style="margin-top:.3rem"><button class="btn chico sec" data-estado="${esc(u.uid)}" data-a="${u.estado === 'activo' ? 'suspendido' : 'activo'}">${u.estado === 'activo' ? 'Suspender' : 'Activar'}</button>
      <button class="btn chico sec" data-reset="${esc(u.uid)}">Enlace de contraseña</button><button class="btn chico sec" data-correo="${esc(u.uid)}" data-actual="${esc(u.email)}">Cambiar correo</button>
      <button class="btn chico rojo" data-borrar="${esc(u.uid)}" data-nombre="${esc(u.nombre)}">Borrar</button></div></div>`).join('') : '<p class="nota">Todavía no hay cuentas.</p>';
    $('#a-servicios').textContent = `Correos (RESEND_API_KEY): ${e.correo ? 'activado ✓' : 'no activado'} · Búsqueda de fotos (PIXABAY_API_KEY o PEXELS_API_KEY): ${e.imagenes ? 'activada ✓' : 'no activada'}`;
  }
  async function entrarAdmin() {
    try { await cargar(); try { sessionStorage.setItem('cuentas_admin', clave); } catch (e) { /* sin almacenamiento */ } }
    catch (e) { $('#a-login').classList.remove('oculto'); $('#a-app').classList.add('oculto'); if (clave) $('#a-error').textContent = e.message; clave = ''; try { sessionStorage.removeItem('cuentas_admin'); } catch (x) { /* sin almacenamiento */ } }
  }
  $('#a-form').addEventListener('submit', (e) => { e.preventDefault(); clave = $('#a-clave').value; entrarAdmin(); });
  $('#a-salir').addEventListener('click', () => { clave = ''; try { sessionStorage.removeItem('cuentas_admin'); } catch (e) { /* sin almacenamiento */ } location.reload(); });
  $('#u-actualizar').addEventListener('click', () => cargar().catch((e) => aviso(e.message, true)));
  let ultimo = '';
  $('#inv-crear').addEventListener('click', async () => {
    try {
      const r = await api('POST', 'invitaciones', { nota: $('#inv-nota').value });
      creados.push(r.codigo); ultimo = r.codigo; $('#inv-nota').value = '';
      $('#inv-nuevo-codigo').textContent = r.codigo; $('#inv-nuevo').classList.remove('oculto');
      await cargar();
    } catch (e) { aviso(e.message, true); }
  });
  $('#inv-copiar').addEventListener('click', async () => {
    const t = `Hola 👋 Te invito a usar la app Cuentas de Clientes.\nEntrá a ${location.origin}, tocá "Crear cuenta" y usá este código de invitación: ${ultimo}\n(El código sirve una sola vez.)`;
    try { await navigator.clipboard.writeText(t); aviso('Mensaje copiado.'); } catch (e) { prompt('Copiá el mensaje:', t); }
  });
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.anular) { if (!confirm('¿Anular el código ' + b.dataset.anular + '?')) return; await api('DELETE', 'invitaciones/' + b.dataset.anular); const i = creados.indexOf(b.dataset.anular); if (i >= 0) creados.splice(i, 1); await pausa(1100); await cargar(); }
      else if (b.dataset.estado) { await api('POST', `usuarios/${b.dataset.estado}/estado`, { estado: b.dataset.a }); await cargar(); }
      else if (b.dataset.reset) { const r = await api('POST', `usuarios/${b.dataset.reset}/reset`, {}); prompt('Enlace para elegir contraseña nueva (vale 1 hora). Copialo y mandáselo:', r.enlace); }
      else if (b.dataset.correo) { const n = prompt('Correo nuevo:', b.dataset.actual); if (!n) return; await api('POST', `usuarios/${b.dataset.correo}/correo`, { email: n }); aviso('Correo cambiado.'); await cargar(); }
      else if (b.dataset.borrar) {
        const t = prompt(`Se borra PARA SIEMPRE la cuenta de ${b.dataset.nombre} con todos sus clientes, cuentas y fotos.\nEscribí BORRAR para confirmar:`);
        if (t == null) return; if (t.trim() !== 'BORRAR') return aviso('No se borró nada.', true);
        aviso('Borrando…'); let v = 0, r;
        do { if (v++) await pausa(1500); r = await api('POST', `usuarios/${b.dataset.borrar}/borrar`, { confirmar: 'BORRAR' }); } while (r.pendiente && v < 40);
        aviso('Cuenta borrada.'); await pausa(1200); await cargar();
      }
    } catch (e) { aviso(e.message, true); }
  });
  if (clave) entrarAdmin(); else $('#a-login').classList.remove('oculto');
  window.verClave(document);
})();

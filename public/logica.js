'use strict';
/* Lógica de las cuentas a pagos. La usan el navegador (window.Logica) y el Worker (import), así el correo
   y la pantalla siempre calculan lo mismo. Todas las fechas son texto AAAA-MM-DD. Moneda: colones. */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Logica = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  const FRECUENCIAS = { semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual', contado: 'Contado (un solo pago)', dias: 'Días fijos del mes' };
  const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MAX_PAGOS = 400;
  const r2 = (n) => Math.round((+n || 0) * 100) / 100;

  function partes(f) { const [y, m, d] = String(f).split('-').map(Number); return { y, m, d }; }
  function iso(y, m, d) { return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10); }
  function esFecha(f) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f || '')) return false;
    const p = partes(f);
    return iso(p.y, p.m, p.d) === f;
  }
  function sumarDias(f, n) { const p = partes(f); return iso(p.y, p.m, p.d + n); }
  function diasEntre(a, b) { const x = partes(a), y = partes(b); return Math.round((Date.UTC(y.y, y.m - 1, y.d) - Date.UTC(x.y, x.m - 1, x.d)) / 86400000); }
  /* Fecha del pago número i (0 = el primero). Semanal: cada 7 días. Quincenal: cada 15 días.
     Mensual: el mismo día de cada mes (si el mes no tiene ese día, el último día del mes). */
  /* Días fijos del mes (ej. 15 y 30): hasta 4 días entre 1 y 31. Un día que el mes no tiene (30 en febrero, 31 en abril)
     cae el último día de ese mes. El primer pago es el primer día configurado que cae en la fecha de inicio o después. */
  function normalizarDias(d) {
    const v = (Array.isArray(d) ? d : []).map((x) => parseInt(x, 10)).filter((x) => x >= 1 && x <= 31);
    return Array.from(new Set(v)).sort((a, b) => a - b).slice(0, 4);
  }
  function fechasDias(desde, dias, n) {
    const out = [];
    if (!dias.length) return out;
    const p = partes(desde);
    let y = p.y, m = p.m;
    for (let guard = 0; out.length < n && guard < 3000; guard++) {
      const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
      for (const d of Array.from(new Set(dias.map((x) => Math.min(x, ultimo)))).sort((a, b) => a - b)) {
        const f = iso(y, m, d);
        if (f >= desde) out.push(f);
      }
      if (++m > 12) { m = 1; y++; }
    }
    return out.slice(0, n);
  }
  function diaDeSemana(f) { const p = partes(f); return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); }
  const diaSemanaValido = (d) => Number.isInteger(d) && d >= 0 && d <= 6;
  function descFrecuencia(c) {
    const d = normalizarDias(c.diasMes);
    const lista = (x) => (x.length === 1 ? `${x[0]}` : `${x.slice(0, -1).join(', ')} y ${x[x.length - 1]}`);
    if (c.frecuencia === 'contado') return 'Contado (un solo pago)';
    if (c.frecuencia === 'semanal') return diaSemanaValido(c.diaSemana) ? `Semanal · los ${DIAS_SEMANA[c.diaSemana]}` : 'Semanal';
    if (c.frecuencia === 'quincenal') return d.length ? `Quincenal · los ${lista(d)} de cada mes` : 'Quincenal';
    if (c.frecuencia === 'mensual') return d.length ? `Mensual · el ${d[0]} de cada mes` : 'Mensual';
    if (!d.length) return FRECUENCIAS.dias;
    return d.length === 1 ? `El ${d[0]} de cada mes` : `Los ${lista(d)} de cada mes`;
  }
  /* Fechas de pago de una cuenta (las primeras n). `primerPago` es la fecha desde la cual se cuenta (en Contado, la fecha del pago).
     Semanal con día de la semana: el primer pago es el primer ese día desde esa fecha. Quincenal y Mensual con días del mes (15 y 30 / el 15):
     igual que los días fijos. Sin esos datos (cuentas viejas) se mantiene el cálculo anterior: cada 7 días, cada 15 días, mismo día cada mes. */
  function fechasDeCuenta(c, n) {
    const f = c.frecuencia, dias = normalizarDias(c.diasMes);
    if (f === 'contado') return [c.primerPago].slice(0, n);
    if (f === 'dias' || ((f === 'quincenal' || f === 'mensual') && dias.length)) return fechasDias(c.primerPago, f === 'mensual' ? dias.slice(0, 1) : dias, n);
    if (f === 'semanal' && diaSemanaValido(c.diaSemana)) {
      const inicio = sumarDias(c.primerPago, (c.diaSemana - diaDeSemana(c.primerPago) + 7) % 7);
      return Array.from({ length: n }, (_, i) => sumarDias(inicio, 7 * i));
    }
    return Array.from({ length: n }, (_, i) => fechaPago(c.primerPago, f, i));
  }
  function fechaPago(primero, frecuencia, i, dias) {
    if (frecuencia === 'dias') return fechasDias(primero, normalizarDias(dias), i + 1)[i];
    if (frecuencia === 'contado') return primero;
    if (frecuencia === 'semanal') return sumarDias(primero, 7 * i);
    if (frecuencia === 'quincenal') return sumarDias(primero, 15 * i);
    const p = partes(primero);
    const total = p.m - 1 + i;
    const y = p.y + Math.floor(total / 12), m = (total % 12) + 1;
    const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return iso(y, m, Math.min(p.d, ultimo));
  }
  function numPagos(total, cuota) {
    if (!(total > 0) || !(cuota > 0)) return 0;
    return Math.min(MAX_PAGOS, Math.ceil(total / cuota - 1e-9));
  }
  function cuotaPorPagos(total, n) { return n > 0 ? Math.ceil(total / n) : 0; }

  function calendario(c) {
    const total = r2(c.total), cuota = r2(c.cuota), n = numPagos(total, cuota);
    const out = [];
    const fechas = fechasDeCuenta(c, n);
    for (let i = 0; i < n; i++) {
      const acum = Math.min(r2(cuota * (i + 1)), total);
      const antes = Math.min(r2(cuota * i), total);
      const fecha = fechas[i];
      if (!fecha) break;
      out.push({ n: i + 1, fecha, monto: r2(acum - antes), acum });
    }
    return out;
  }
  function totalAbonado(c) { return r2((c.abonos || []).reduce((s, a) => s + (+a.monto || 0), 0)); }

  /* Estado de una cuenta a una fecha. `corresponde` = lo que debería estar pagado hasta hoy y falta (atrasado + de hoy). */
  function resumen(c, hoy) {
    const total = r2(c.total), pagado = totalAbonado(c);
    const saldo = Math.max(0, r2(total - pagado));
    let vencido = 0, deHoy = 0, primeraVencida = null, proxima = null;
    const cuotas = calendario(c).map((q) => {
      const cubierta = pagado + 0.005 >= q.acum;
      const falta = cubierta ? 0 : r2(Math.min(q.monto, q.acum - pagado));
      let estado = 'pendiente';
      if (cubierta) estado = 'pagada';
      else if (q.fecha < hoy) estado = 'vencida';
      else if (q.fecha === hoy) estado = 'hoy';
      if (estado === 'vencida') { vencido = r2(vencido + falta); if (!primeraVencida) primeraVencida = q.fecha; }
      if (estado === 'hoy') deHoy = r2(deHoy + falta);
      const parcial = !cubierta && falta < q.monto - 0.005;
      const x = Object.assign({}, q, { estado, falta, parcial });
      if (!cubierta && !proxima) proxima = x;
      return x;
    });
    const cancelada = c.estado === 'cancelada';
    let estado = 'al-dia';
    if (cancelada) estado = 'cancelada';
    else if (saldo < 0.005) estado = 'saldada';
    else if (vencido > 0) estado = 'atrasada';
    return {
      total, pagado, saldo, cuotas, vencido, deHoy, corresponde: r2(vencido + deHoy), proxima,
      diasAtraso: primeraVencida ? diasEntre(primeraVencida, hoy) : 0, estado,
      activa: !cancelada && saldo >= 0.005,
    };
  }

  /* Cobros que corresponden hasta hoy, de todas las cuentas activas. */
  function cobros(doc, hoy) {
    const clientes = new Map(((doc && doc.clientes) || []).map((x) => [x.id, x]));
    const lista = [];
    let atrasado = 0, hoyMonto = 0;
    for (const c of (doc && doc.cuentas) || []) {
      const cliente = clientes.get(c.clienteId);
      if (!cliente) continue;
      const r = resumen(c, hoy);
      if (!r.activa || r.corresponde < 0.005) continue;
      atrasado = r2(atrasado + r.vencido); hoyMonto = r2(hoyMonto + r.deHoy);
      lista.push({ cuenta: c, cliente, r });
    }
    lista.sort((a, b) => b.r.diasAtraso - a.r.diasAtraso || a.cliente.nombre.localeCompare(b.cliente.nombre));
    return { lista, atrasado, hoy: hoyMonto, total: r2(atrasado + hoyMonto) };
  }

  /* Artículos de una cuenta: [{id, nombre, cantidad, precio (c/u, 0 = sin precio), tieneImg}]. Las cuentas viejas (un solo
     artículo en texto) se convierten en una lista de un artículo cuyo id es el de la cuenta, así su foto sigue siendo la misma. */
  function tituloArticulos(arts) {
    const n = arts.map((a) => (String(a.nombre || '').trim() || 'Artículo') + (a.cantidad > 1 ? ` ×${a.cantidad}` : ''));
    return n.length <= 3 ? n.join(', ') : n.slice(0, 2).join(', ') + ` y ${n.length - 2} más`;
  }
  function normalizarCuenta(c) {
    let arts = Array.isArray(c.articulos) ? c.articulos.filter((a) => a && typeof a === 'object') : [];
    if (!arts.length) arts = [{ id: c.id, nombre: c.articulo || 'Artículo', cantidad: 1, precio: 0, tieneImg: !!c.tieneImg }];
    c.articulos = arts.map((a) => ({ id: a.id, nombre: String(a.nombre == null ? '' : a.nombre), cantidad: Math.max(1, Math.min(999, parseInt(a.cantidad, 10) || 1)), precio: r2(a.precio) > 0 ? r2(a.precio) : 0, tieneImg: !!a.tieneImg }));
    c.articulo = tituloArticulos(c.articulos);
    c.tieneImg = c.articulos.some((a) => a.tieneImg);
    return c;
  }
  function lineasArticulos(c) {
    const arts = c.articulos || [];
    if (arts.length > 1) return ['Artículos:'].concat(arts.map((a) => `• ${a.cantidad > 1 ? a.cantidad + ' × ' : ''}${a.nombre}`));
    return [`Artículo: ${c.articulo}`];
  }
  /* Pagos que vienen (después de hoy, hasta `dias` días), agrupados por fecha: lo que falta de cada cuota que todavía no vence. */
  function proximos(doc, hoy, dias) {
    const limite = sumarDias(hoy, dias || 45);
    const clientes = new Map(((doc && doc.clientes) || []).map((x) => [x.id, x]));
    const porFecha = new Map();
    for (const c of (doc && doc.cuentas) || []) {
      const cliente = clientes.get(c.clienteId);
      if (!cliente) continue;
      const r = resumen(c, hoy);
      if (!r.activa) continue;
      for (const q of r.cuotas) {
        if (q.estado !== 'pendiente' || q.fecha > limite || q.falta < 0.005) continue;
        if (!porFecha.has(q.fecha)) porFecha.set(q.fecha, []);
        porFecha.get(q.fecha).push({ cuenta: c, cliente, monto: q.falta, n: q.n });
      }
    }
    return Array.from(porFecha.keys()).sort().map((fecha) => {
      const items = porFecha.get(fecha).sort((a, b) => a.cliente.nombre.localeCompare(b.cliente.nombre));
      return { fecha, items, total: r2(items.reduce((t, x) => t + x.monto, 0)) };
    });
  }
  function etiquetaFecha(f, hoy) {
    const d = DIAS_SEMANA[diaDeSemana(f)];
    const nombre = d[0].toUpperCase() + d.slice(1);
    const dif = diasEntre(hoy, f);
    return `${dif === 1 ? 'Mañana · ' : ''}${nombre} ${fechaCorta(f)}`;
  }
  function dinero(n) { return '₡' + r2(n).toLocaleString('es-CR', { maximumFractionDigits: 2 }); }
  function fechaCorta(f) { if (!esFecha(f)) return ''; const p = partes(f); return `${String(p.d).padStart(2, '0')}/${String(p.m).padStart(2, '0')}/${p.y}`; }

  /* Número para wa.me: solo dígitos; 8 dígitos = número de Costa Rica (se antepone el prefijo). */
  function telefonoWa(tel, prefijo) {
    let d = String(tel || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.length === 8) d = String(prefijo || '506').replace(/\D/g, '') + d;
    return d.length >= 8 ? d : '';
  }
  function enlaceWa(tel, prefijo, texto) {
    const t = telefonoWa(tel, prefijo);
    return `https://wa.me/${t}?text=${encodeURIComponent(texto)}`;
  }

  function textoComprobante(negocio, cliente, cuenta, abono, hoy) {
    const r = resumen(cuenta, hoy);
    const L = [`*COMPROBANTE DE ABONO* ✅`, negocio ? `_${negocio}_` : '', ''];
    L.push(`Recibo N° ${abono.nro || ''}`.trim());
    L.push(`Cliente: ${cliente.nombre}`);
    L.push(...lineasArticulos(cuenta));
    L.push(`Fecha del abono: ${fechaCorta(abono.fecha)}`);
    L.push(`*Abono recibido: ${dinero(abono.monto)}*`, '');
    L.push(`Total de la cuenta: ${dinero(r.total)}`);
    L.push(`Total abonado: ${dinero(r.pagado)}`);
    L.push(`*Saldo pendiente: ${dinero(r.saldo)}*`);
    if (r.saldo < 0.005) L.push('', '🎉 ¡Su cuenta quedó cancelada en su totalidad!');
    else if (r.proxima) L.push(`Próximo pago: ${fechaCorta(r.proxima.fecha)} · ${dinero(r.proxima.falta)}`);
    L.push('', '¡Gracias por su pago!');
    return L.filter((x, i, a) => !(x === '' && a[i - 1] === '')).join('\n');
  }
  function textoEstado(negocio, cliente, cuenta, hoy) {
    const r = resumen(cuenta, hoy);
    const L = [`*ESTADO DE CUENTA*`, negocio ? `_${negocio}_` : '', ''];
    L.push(`Cliente: ${cliente.nombre}`, ...lineasArticulos(cuenta), `Pagos: ${descFrecuencia(cuenta)} · ${dinero(cuenta.cuota)}`, '');
    const ab = (cuenta.abonos || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.nro || 0) - (b.nro || 0));
    if (ab.length) { L.push('*Abonos:*'); ab.forEach((a) => L.push(`• ${fechaCorta(a.fecha)}  ${dinero(a.monto)}`)); L.push(''); }
    else L.push('Todavía no hay abonos.', '');
    L.push(`Total de la cuenta: ${dinero(r.total)}`, `Total abonado: ${dinero(r.pagado)}`, `*Saldo pendiente: ${dinero(r.saldo)}*`);
    if (r.vencido > 0) L.push(`Pagos atrasados: ${dinero(r.vencido)}`);
    if (r.saldo >= 0.005 && r.proxima) L.push(`Próximo pago: ${fechaCorta(r.proxima.fecha)} · ${dinero(r.proxima.falta)}`);
    return L.join('\n');
  }

  return { proximos, etiquetaFecha, DIAS_SEMANA, diaDeSemana, fechasDeCuenta, normalizarDias, fechasDias, descFrecuencia, tituloArticulos, normalizarCuenta, lineasArticulos, FRECUENCIAS, MAX_PAGOS, r2, esFecha, sumarDias, diasEntre, fechaPago, numPagos, cuotaPorPagos, calendario, totalAbonado, resumen, cobros, dinero, fechaCorta, telefonoWa, enlaceWa, textoComprobante, textoEstado };
});

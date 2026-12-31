import { createRequire } from 'module';
const L = createRequire(import.meta.url)('../public/logica.js');
let ok = 0, mal = 0;
const t = (n, c) => { if (c) ok++; else { mal++; console.log('FALLA:', n); } };
const eq = (n, a, b) => t(`${n}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`, JSON.stringify(a) === JSON.stringify(b));

eq('semanal', L.fechaPago('2027-01-01', 'semanal', 2), '2027-01-15');
eq('quincenal', L.fechaPago('2027-01-01', 'quincenal', 3), '2027-02-15');
eq('mensual', L.fechaPago('2027-01-31', 'mensual', 1), '2027-02-28');
eq('mensual bisiesto', L.fechaPago('2028-01-31', 'mensual', 1), '2028-02-29');
eq('mensual vuelve al 31', L.fechaPago('2027-01-31', 'mensual', 2), '2027-03-31');
eq('mensual cambio de año', L.fechaPago('2027-11-15', 'mensual', 3), '2028-02-15');
eq('mensual 12', L.fechaPago('2027-05-10', 'mensual', 12), '2028-05-10');
eq('pagos', L.numPagos(100000, 30000), 4);
eq('pagos exacto', L.numPagos(90000, 30000), 3);
eq('cuota por pagos', L.cuotaPorPagos(100000, 3), 33334);
eq('pagos 0', L.numPagos(0, 5), 0);

const c = { total: 100000, cuota: 30000, frecuencia: 'semanal', primerPago: '2027-01-08', abonos: [] };
const cal = L.calendario(c);
eq('calendario n', cal.length, 4);
eq('ultima cuota', cal[3].monto, 10000);
eq('suma cuotas', cal.reduce((s, x) => s + x.monto, 0), 100000);
let r = L.resumen(c, '2027-01-07');
eq('antes del primero', [r.corresponde, r.estado, r.proxima.fecha], [0, 'al-dia', '2027-01-08']);
r = L.resumen(c, '2027-01-08');
eq('hoy', [r.deHoy, r.vencido, r.corresponde, r.cuotas[0].estado], [30000, 0, 30000, 'hoy']);
r = L.resumen(c, '2027-01-20');
eq('atrasada 2 cuotas', [r.vencido, r.estado, r.diasAtraso], [60000, 'atrasada', 12]);
c.abonos = [{ monto: 30000, fecha: '2027-01-08' }];
r = L.resumen(c, '2027-01-20');
eq('abono cubre primera', [r.pagado, r.saldo, r.vencido, r.cuotas[0].estado], [30000, 70000, 30000, 'pagada']);
c.abonos.push({ monto: 10000, fecha: '2027-01-16' });
r = L.resumen(c, '2027-01-20');
eq('abono parcial', [r.vencido, r.cuotas[1].parcial, r.cuotas[1].falta, r.proxima.falta], [20000, true, 20000, 20000]);
r = L.resumen(c, '2027-01-10');
eq('adelantado', [r.corresponde, r.estado], [0, 'al-dia']);
c.abonos = [{ monto: 100000, fecha: '2027-01-09' }];
r = L.resumen(c, '2027-06-01');
eq('saldada', [r.saldo, r.estado, r.activa, r.corresponde], [0, 'saldada', false, 0]);
c.abonos = []; c.estado = 'cancelada';
r = L.resumen(c, '2027-06-01');
eq('cancelada', [r.estado, r.activa, r.corresponde], ['cancelada', false, 0 + r.vencido]);
const cob0 = L.cobros({ clientes: [{ id: 'a', nombre: 'Ana' }], cuentas: [c].map((x) => Object.assign({}, x, { clienteId: 'a' })) }, '2027-06-01');
eq('cancelada no se cobra', cob0.lista.length, 0);

// decimales y flotantes
const d = { total: 100, cuota: 33.33, frecuencia: 'mensual', primerPago: '2027-01-31', abonos: [{ monto: 33.33 }, { monto: 33.33 }, { monto: 33.33 }, { monto: 0.01 }] };
r = L.resumen(d, '2027-12-31');
eq('flotantes', [r.pagado, r.saldo, r.estado], [100, 0, 'saldada']);
eq('cuotas decimales suman total', L.calendario(d).reduce((s, x) => s + x.monto, 0), 100);

// cobros
const doc = {
  clientes: [{ id: 'a', nombre: 'Ana' }, { id: 'b', nombre: 'Beto' }],
  cuentas: [
    { id: 'c1', clienteId: 'a', articulo: 'Olla', total: 60000, cuota: 20000, frecuencia: 'semanal', primerPago: '2027-01-01', abonos: [] },
    { id: 'c2', clienteId: 'b', articulo: 'Zapatos', total: 40000, cuota: 10000, frecuencia: 'quincenal', primerPago: '2027-01-15', abonos: [] },
    { id: 'c3', clienteId: 'zz', articulo: 'Huérfana', total: 1000, cuota: 100, frecuencia: 'semanal', primerPago: '2027-01-01', abonos: [] },
  ],
};
const cob = L.cobros(doc, '2027-01-15');
eq('cobros total', [cob.atrasado, cob.hoy, cob.total, cob.lista.length], [40000, 30000, 70000, 2]);
eq('orden por atraso', cob.lista[0].cliente.nombre, 'Ana');

// textos y teléfonos
eq('tel 8 dígitos', L.telefonoWa('8888-1234', '506'), '50688881234');
eq('tel con 506', L.telefonoWa('+506 8888 1234', '506'), '50688881234');
eq('tel 00', L.telefonoWa('00506 88881234'), '50688881234');
eq('tel malo', L.telefonoWa('123'), '');
eq('tel prefijo con +', L.telefonoWa('88881234', '+506'), '50688881234');
const cu = Object.assign({}, doc.cuentas[0], { abonos: [{ id: 'x', nro: 1, fecha: '2027-01-02', monto: 20000 }] });
const txt = L.textoComprobante('Tienda Nancy', doc.clientes[0], cu, cu.abonos[0], '2027-01-02');
t('comprobante incluye abono', txt.includes('Abono recibido: ₡20') && txt.includes('Saldo pendiente: ₡40'));
t('comprobante próximo pago', txt.includes('Próximo pago: 08/01/2027'));
t('comprobante recibo', txt.includes('Recibo N° 1'));
cu.abonos.push({ nro: 2, fecha: '2027-01-03', monto: 40000 });
const txt2 = L.textoComprobante('', doc.clientes[0], cu, cu.abonos[1], '2027-01-03');
t('comprobante cancelada', txt2.includes('cancelada en su totalidad') && !txt2.includes('Próximo pago'));
const est = L.textoEstado('X', doc.clientes[0], cu, '2027-01-03');
t('estado lista abonos', est.includes('• 02/01/2027') && est.includes('• 03/01/2027'));
t('enlace wa', L.enlaceWa('88881234', '506', 'hola mundo').startsWith('https://wa.me/50688881234?text=hola%20mundo'));
t('fecha válida', L.esFecha('2027-02-28') && !L.esFecha('2027-02-30') && !L.esFecha('x'));
// varios artículos
const perf = [{ id: 'art-0000001', nombre: 'Perfume Dior', cantidad: 1, precio: 45000 }, { id: 'art-0000002', nombre: 'Perfume Chanel', cantidad: 2, precio: 0 }];
eq('título de 2 artículos', L.tituloArticulos(perf), 'Perfume Dior, Perfume Chanel ×2');
eq('título de 5 artículos', L.tituloArticulos([1, 2, 3, 4, 5].map((n) => ({ nombre: 'P' + n, cantidad: 1 }))), 'P1, P2 y 3 más');
const vieja = L.normalizarCuenta({ id: 'cuenta-000001', articulo: 'Olla', tieneImg: true });
eq('cuenta vieja → un artículo con el id de la cuenta', [vieja.articulos.length, vieja.articulos[0].id, vieja.articulos[0].tieneImg, vieja.articulo], [1, 'cuenta-000001', true, 'Olla']);
const nueva = L.normalizarCuenta({ id: 'c', articulos: [{ id: 'a1', nombre: ' X ', cantidad: '3', precio: '-5' }, { id: 'a2', nombre: 'Y', cantidad: 0, tieneImg: 1 }] });
eq('normaliza cantidad, precio y foto', [nueva.articulos[0].cantidad, nueva.articulos[0].precio, nueva.articulos[1].cantidad, nueva.tieneImg], [3, 0, 1, true]);
const cm = { ...doc.cuentas[0], articulos: perf, articulo: L.tituloArticulos(perf), abonos: [{ nro: 1, fecha: '2027-01-02', monto: 20000 }] };
const tm = L.textoComprobante('T', doc.clientes[0], cm, cm.abonos[0], '2027-01-02');
t('comprobante lista los artículos', tm.includes('Artículos:') && tm.includes('• Perfume Dior') && tm.includes('• 2 × Perfume Chanel'));
t('estado de cuenta lista los artículos', L.textoEstado('T', doc.clientes[0], cm, '2027-01-02').includes('• 2 × Perfume Chanel'));
t('un solo artículo sigue en una línea', L.textoComprobante('T', doc.clientes[0], L.normalizarCuenta({ ...doc.cuentas[0] }), cu.abonos[0], '2027-01-02').includes('Artículo: Olla'));
// días fijos del mes
eq('15 y 30 desde el 10', L.fechasDias('2027-01-10', [15, 30], 6), ['2027-01-15', '2027-01-30', '2027-02-15', '2027-02-28', '2027-03-15', '2027-03-30']);
eq('el día de inicio cuenta', L.fechasDias('2027-01-15', [15, 30], 2), ['2027-01-15', '2027-01-30']);
eq('desde el 31 salta al 15 del mes siguiente', L.fechasDias('2027-01-31', [15, 30], 2), ['2027-02-15', '2027-02-28']);
eq('30 y 31 en febrero es un solo pago', L.fechasDias('2027-02-01', [30, 31], 3), ['2027-02-28', '2027-03-30', '2027-03-31']);
eq('bisiesto', L.fechasDias('2028-02-01', [30], 1), ['2028-02-29']);
eq('cambio de año', L.fechasDias('2027-12-20', [15, 30], 3), ['2027-12-30', '2028-01-15', '2028-01-30']);
eq('normaliza días', L.normalizarDias(['30', 15, 15, 0, 32, 'x', 1, 2, 3]), [1, 2, 3, 15]);
eq('sin días no hay pagos', L.calendario({ total: 100, cuota: 50, frecuencia: 'dias', diasMes: [], primerPago: '2027-01-01' }), []);
eq('descripción', [L.descFrecuencia({ frecuencia: 'dias', diasMes: [15, 30] }), L.descFrecuencia({ frecuencia: 'dias', diasMes: [5] }), L.descFrecuencia({ frecuencia: 'semanal' })], ['Los 15 y 30 de cada mes', 'El 5 de cada mes', 'Semanal']);
const q1 = { total: 60000, cuota: 20000, frecuencia: 'dias', diasMes: [15, 30], primerPago: '2027-01-10', abonos: [] };
const cq = L.calendario(q1);
eq('calendario 15 y 30', cq.map((x) => x.fecha), ['2027-01-15', '2027-01-30', '2027-02-15']);
let rq = L.resumen(q1, '2027-01-31');
eq('atraso con días fijos', [rq.vencido, rq.proxima.fecha, rq.diasAtraso, rq.estado], [40000, '2027-01-15', 16, 'atrasada']);
rq = L.resumen({ ...q1, abonos: [{ monto: 40000 }] }, '2027-01-31'); eq('al día con días fijos', [rq.corresponde, rq.estado], [0, 'al-dia']);
t('estado de cuenta describe los días', L.textoEstado('X', { nombre: 'A' }, { ...q1, articulo: 'x' }, '2027-01-31').includes('Los 15 y 30 de cada mes'));
// semanal con día de la semana (2027-01-01 es viernes)
const sem = (extra) => ({ total: 40000, cuota: 10000, frecuencia: 'semanal', primerPago: '2027-01-01', abonos: [], ...extra });
eq('día de la semana', [L.diaDeSemana('2027-01-01'), L.diaDeSemana('2027-01-03')], [5, 0]);
eq('semanal sin día: igual que antes', L.calendario(sem()).map((x) => x.fecha), ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22']);
eq('semanal los viernes (la fecha de inicio ya es viernes)', L.calendario(sem({ diaSemana: 5 })).map((x) => x.fecha), ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22']);
eq('semanal los lunes desde un viernes', L.calendario(sem({ diaSemana: 1 })).map((x) => x.fecha), ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
eq('semanal los domingos', L.calendario(sem({ diaSemana: 0 }))[0].fecha, '2027-01-03');
eq('semanal los jueves desde un viernes', L.calendario(sem({ diaSemana: 4 }))[0].fecha, '2027-01-07');
eq('descripción semanal', L.descFrecuencia(sem({ diaSemana: 3 })), 'Semanal · los miércoles');
// quincenal con 15 y 30 / mensual con un día
const qn = (extra) => ({ total: 40000, cuota: 10000, frecuencia: 'quincenal', primerPago: '2027-01-10', abonos: [], ...extra });
eq('quincenal 15 y 30', L.calendario(qn({ diasMes: [15, 30] })).map((x) => x.fecha), ['2027-01-15', '2027-01-30', '2027-02-15', '2027-02-28']);
eq('quincenal sin días: cada 15 días como antes', L.calendario(qn()).map((x) => x.fecha), ['2027-01-10', '2027-01-25', '2027-02-09', '2027-02-24']);
eq('descripción quincenal', L.descFrecuencia(qn({ diasMes: [15, 30] })), 'Quincenal · los 15 y 30 de cada mes');
const mn = (extra) => ({ total: 30000, cuota: 10000, frecuencia: 'mensual', primerPago: '2027-01-20', abonos: [], ...extra });
eq('mensual el día 15 desde el 20', L.calendario(mn({ diasMes: [15] })).map((x) => x.fecha), ['2027-02-15', '2027-03-15', '2027-04-15']);
eq('mensual el 30 pasa por febrero', L.calendario(mn({ diasMes: [30], primerPago: '2027-01-01' })).map((x) => x.fecha), ['2027-01-30', '2027-02-28', '2027-03-30']);
eq('mensual sin día: mismo día de cada mes como antes', L.calendario(mn()).map((x) => x.fecha), ['2027-01-20', '2027-02-20', '2027-03-20']);
eq('mensual usa solo un día', L.calendario(mn({ diasMes: [5, 20] })).map((x) => x.fecha), ['2027-02-05', '2027-03-05', '2027-04-05']);
eq('descripción mensual', L.descFrecuencia(mn({ diasMes: [15] })), 'Mensual · el 15 de cada mes');
// contado
const ct = { total: 85000, cuota: 85000, frecuencia: 'contado', primerPago: '2027-02-10', abonos: [] };
eq('contado: un solo pago por el total', L.calendario(ct).map((x) => [x.fecha, x.monto]), [['2027-02-10', 85000]]);
let rc = L.resumen(ct, '2027-02-09'); eq('contado antes de la fecha', [rc.corresponde, rc.estado, rc.proxima.falta], [0, 'al-dia', 85000]);
rc = L.resumen(ct, '2027-02-10'); eq('contado el día del pago', [rc.deHoy, rc.corresponde], [85000, 85000]);
rc = L.resumen({ ...ct, abonos: [{ monto: 30000 }] }, '2027-02-20'); eq('contado con abono parcial vencido', [rc.vencido, rc.estado, rc.diasAtraso], [55000, 'atrasada', 10]);
rc = L.resumen({ ...ct, abonos: [{ monto: 85000 }] }, '2027-03-20'); eq('contado pagado', [rc.estado, rc.saldo], ['saldada', 0]);
eq('descripción contado', L.descFrecuencia(ct), 'Contado (un solo pago)');
// próximos cobros por fecha
const dp = { clientes: [{ id: 'a', nombre: 'Ana' }, { id: 'b', nombre: 'Beto' }], cuentas: [
  { id: 'c1', clienteId: 'a', articulo: 'Perfume', total: 40000, cuota: 10000, frecuencia: 'quincenal', diasMes: [15, 30], primerPago: '2027-01-10', abonos: [] },
  { id: 'c2', clienteId: 'b', articulo: 'Zapatos', total: 20000, cuota: 10000, frecuencia: 'mensual', diasMes: [15], primerPago: '2027-01-01', abonos: [] },
  { id: 'c3', clienteId: 'b', articulo: 'Cancelada', total: 20000, cuota: 10000, frecuencia: 'mensual', diasMes: [15], primerPago: '2027-01-01', abonos: [], estado: 'cancelada' }] };
const px = L.proximos(dp, '2027-01-12', 45);
eq('próximos agrupados por fecha', px.map((g) => [g.fecha, g.total, g.items.length]), [['2027-01-15', 20000, 2], ['2027-01-30', 10000, 1], ['2027-02-15', 20000, 2]]);
eq('próximos: dentro del límite de días', L.proximos(dp, '2027-01-12', 5).map((g) => g.fecha), ['2027-01-15']);
eq('próximos ordena por cliente', px[0].items.map((x) => x.cliente.nombre), ['Ana', 'Beto']);
const dp2 = JSON.parse(JSON.stringify(dp)); dp2.cuentas[0].abonos = [{ monto: 15000 }];
eq('próximos descuenta lo ya abonado', L.proximos(dp2, '2027-01-12', 20).map((g) => [g.fecha, g.items.filter((x) => x.cliente.nombre === 'Ana').map((x) => x.monto)]).slice(0, 2), [['2027-01-15', []], ['2027-01-30', [5000]]]);
eq('etiqueta de fecha', [L.etiquetaFecha('2027-01-15', '2027-01-12'), L.etiquetaFecha('2027-01-13', '2027-01-12')], ['Viernes 15/01/2027', 'Mañana · Miércoles 13/01/2027']);
console.log(`logica: ${ok} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);

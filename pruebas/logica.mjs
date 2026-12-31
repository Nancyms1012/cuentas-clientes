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
console.log(`logica: ${ok} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);

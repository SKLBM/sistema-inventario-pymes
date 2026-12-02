'use strict';

/**
 * Casos de prueba unitarios del cálculo de la sugerencia de compra.
 * Prueban las funciones puras de reposicion.calculo.js, sin base de datos.
 */

const {
  factorZ,
  techo,
  reconstruirStock,
  resumirDemanda,
  calcularSugerencia,
  sugerirProducto,
} = require('../src/services/reposicion.calculo');

// Caso de referencia del método: d = 3, σ = 1,5, R = 7, L = 2, nivel 0,95,
// stock 12, nada en camino y pack de 6.
const REFERENCIA = {
  demanda: { diasValidos: 28, diasExcluidos: 0, diasConVenta: 28, ventaDiaria: 3, desviacion: 1.5 },
  frecuenciaPedidoDias: 7,
  diasEntrega: 2,
  nivelServicio: 0.95,
  stockActual: 12,
  enCamino: 0,
  unidadCompra: 6,
};

const conDemanda = (cambios) => ({ ...REFERENCIA.demanda, ...cambios });

/** Días consecutivos de marzo de 2026 con la venta y el neto indicados. */
const diasDeMarzo = (pares) =>
  pares.map(([venta, neto], i) => ({ dia: `2026-03-${String(i + 1).padStart(2, '0')}`, venta, neto }));

describe('CP-CALC — Cálculo de la sugerencia de compra', () => {
  test('CP-CALC-01: el caso de referencia da SS 7,40, S 35, Qb 23, Q 24 y M 10', () => {
    const r = calcularSugerencia(REFERENCIA);

    expect(r.z).toBe(1.645);
    expect(r.stockSeguridad).toBeCloseTo(7.4025, 4);
    expect(r).toMatchObject({
      diasCobertura: 9,
      nivelObjetivo: 35,
      posicion: 12,
      cantidadBruta: 23,
      cantidadSugerida: 24,
      packs: 4,
      minimoSugerido: 10,
      estado: 'PEDIR',
      avisos: [],
    });
    // Una idea por línea.
    expect(r.explicacion.split('\n')).toEqual([
      'En los últimos 28 días vendiste en promedio 3,0 unidades al día.',
      'Le pides a este proveedor cada 7 días y demora 2 días en entregar, así que necesitas ' +
        'mercadería para 9 días.',
      'En esos 9 días esperas vender 27 unidades; sumando 7,4 de reserva por si vendes más de ' +
        'lo normal, necesitas 35 (redondeado hacia arriba).',
      'Tienes 12 en stock, así que te faltan 23 para llegar a 35: se sugiere pedir 24 (4 packs de 6).',
    ]);
  });

  test('CP-CALC-02: si la posición cubre el nivel objetivo no se pide nada', () => {
    const justo = calcularSugerencia({ ...REFERENCIA, stockActual: 35 });
    const sobra = calcularSugerencia({ ...REFERENCIA, stockActual: 50 });

    expect(justo).toMatchObject({ cantidadBruta: 0, cantidadSugerida: 0, estado: 'SUFICIENTE' });
    expect(sobra).toMatchObject({ cantidadBruta: -15, cantidadSugerida: 0, estado: 'SUFICIENTE' });
    expect(sobra.explicacion).toMatch(
      /\nTienes 50 en stock, suficiente para cubrir las 35 que necesitas, así que no hace falta pedir\.$/
    );
  });

  test('CP-CALC-03: la cantidad se redondea hacia arriba al múltiplo del pack', () => {
    const conPack = (unidadCompra) => calcularSugerencia({ ...REFERENCIA, unidadCompra });

    expect(conPack(1).cantidadSugerida).toBe(23);
    expect(conPack(10)).toMatchObject({ cantidadSugerida: 30, packs: 3 });
    expect(conPack(23)).toMatchObject({ cantidadSugerida: 23, packs: 1 });
    expect(conPack(1).explicacion).toMatch(/te faltan 23 para llegar a 35: se sugiere pedir 23\.$/);
  });

  test('CP-CALC-04: en un perecible el nivel objetivo no pasa de lo que se vende antes de vencer', () => {
    // Dura 5 días: con d = 3 el tope es 15, bajo el nivel objetivo normal de 35.
    const r = calcularSugerencia({ ...REFERENCIA, vidaUtilDias: 5 });

    expect(r).toMatchObject({
      nivelObjetivoSinTope: 35,
      topeVencimiento: 15,
      nivelObjetivo: 15,
      cantidadBruta: 3,
      cantidadSugerida: 6,
      avisos: ['LIMITADO_POR_VENCIMIENTO'],
    });
    expect(r.explicacion).toContain(
      'necesitas 35 (redondeado hacia arriba). Como el producto dura 5 días, se limita a 15, que ' +
        'es lo que alcanzas a vender antes de que venza.\n'
    );
    // El pack de 6 deja 12 + 6 = 18, tres sobre el tope (acordado en la fase 0).
    expect(r.explicacion).toMatch(
      /te faltan 3 para llegar a 15: se sugiere pedir 6 \(1 pack de 6\)\. Al pedir packs completos quedarías con 3 unidades más de lo que alcanzas a vender antes de que venza\.$/
    );

    // Si dura lo suficiente, el tope no se aplica.
    const duradero = calcularSugerencia({ ...REFERENCIA, vidaUtilDias: 30 });
    expect(duradero).toMatchObject({ topeVencimiento: 90, nivelObjetivo: 35, avisos: [] });
  });

  test('CP-CALC-05: con menos de 14 días válidos no se calcula la cantidad (SIN_HISTORIAL)', () => {
    const r = calcularSugerencia({
      ...REFERENCIA,
      demanda: conDemanda({ diasValidos: 13, diasConVenta: 13 }),
    });
    const sinDias = calcularSugerencia({
      ...REFERENCIA,
      demanda: { diasValidos: 0, diasExcluidos: 0, diasConVenta: 0, ventaDiaria: null, desviacion: null },
    });
    const conCatorce = calcularSugerencia({
      ...REFERENCIA,
      demanda: conDemanda({ diasValidos: 14, diasConVenta: 14 }),
    });
    const conAgotados = calcularSugerencia({
      ...REFERENCIA,
      demanda: conDemanda({ diasValidos: 9, diasExcluidos: 19, diasConVenta: 9, ventaDiaria: 2.7 }),
    });

    expect(r).toMatchObject({
      estado: 'SIN_HISTORIAL',
      cantidadSugerida: null,
      nivelObjetivo: null,
      stockSeguridad: null,
      minimoSugerido: null,
    });
    expect(r.explicacion).toBe(
      'Solo hay 13 días con stock para calcular la venta promedio y se necesitan al menos 14: ' +
        'decide la cantidad a mano.\n' +
        'Como referencia, en esos 13 días vendiste en promedio 3,0 unidades al día.'
    );
    expect(sinDias.explicacion).toBe(
      'Todavía no tiene ventas registradas para calcular: decide la cantidad a mano.'
    );
    expect(conAgotados.explicacion).toBe(
      'Solo hay 9 días con stock para calcular la venta promedio y se necesitan al menos 14: ' +
        'decide la cantidad a mano.\n' +
        'No se contaron 19 días en que estuvo agotado.\n' +
        'Como referencia, en esos 9 días vendiste en promedio 2,7 unidades al día.'
    );
    expect(conCatorce.estado).toBe('PEDIR');
  });

  test('CP-CALC-06: sin ventas en la ventana el estado es SIN_ROTACION y no se pide', () => {
    const r = calcularSugerencia({
      ...REFERENCIA,
      stockActual: 0,
      demanda: conDemanda({ diasConVenta: 0, ventaDiaria: 0, desviacion: 0 }),
    });

    expect(r).toMatchObject({
      estado: 'SIN_ROTACION',
      cantidadSugerida: 0,
      minimoSugerido: 0,
      avisos: [],
    });
    expect(r.explicacion).toBe('No se vendió nada en los últimos 28 días, así que no se sugiere pedir.');

    // Con días agotados se aclara en cuántos tuvo stock.
    const conAgotados = calcularSugerencia({
      ...REFERENCIA,
      demanda: conDemanda({ diasValidos: 22, diasExcluidos: 6, diasConVenta: 0, ventaDiaria: 0, desviacion: 0 }),
    });
    expect(conAgotados.explicacion).toBe(
      'No se vendió nada en los 22 días que tuvo stock de los últimos 28, así que no se sugiere pedir.'
    );
  });

  test('CP-CALC-07: vender en menos de la mitad de los días marca VENTA_ESPORADICA, pero se calcula igual', () => {
    const esporadica = calcularSugerencia({ ...REFERENCIA, demanda: conDemanda({ diasConVenta: 13 }) });
    const enElLimite = calcularSugerencia({ ...REFERENCIA, demanda: conDemanda({ diasConVenta: 14 }) });

    // 28 / 13 = 2,15 > 2; 28 / 14 = 2 no lo supera.
    expect(esporadica).toMatchObject({
      estado: 'PEDIR',
      cantidadSugerida: 24,
      avisos: ['VENTA_ESPORADICA'],
    });
    expect(esporadica.explicacion).toMatch(
      /\nAtención: solo hubo ventas en 13 de los 28 días, así que esta sugerencia es menos confiable\.$/
    );
    expect(enElLimite.avisos).toEqual([]);

    // Si hubo días agotados, se aclara que se cuentan solo los días con stock.
    const conAgotados = calcularSugerencia({
      ...REFERENCIA,
      demanda: conDemanda({ diasValidos: 22, diasExcluidos: 6, diasConVenta: 4 }),
    });
    expect(conAgotados.explicacion).toMatch(
      /\nAtención: solo hubo ventas en 4 de los 22 días con stock, así que esta sugerencia es menos confiable\.$/
    );
  });

  test('CP-CALC-08: se excluyen los días sin stock en todo el día, no los de quiebre parcial', () => {
    const dias = diasDeMarzo([
      [5, -5], // tenía 5 y se agotó en el día: cuenta
      [0, 0], // sin stock todo el día: fuera
      [0, 0], // sin stock todo el día: fuera
      [12, 0], // partió en 0, llegaron 12 y se vendieron todas: cuenta
      [4, 6], // partió en 0, llegaron 10 y se vendieron 4: cuenta
      [0, 0], // con stock y sin ventas: cuenta como 0
    ]);

    // Hoy se vendió 1 y quedan 5, así que ayer cerró en 6.
    const serie = reconstruirStock({ dias, stockActual: 5, netoPosterior: -1 });
    expect(serie.map((d) => [d.stockInicio, d.stockCierre])).toEqual([
      [5, 0],
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 6],
      [6, 6],
    ]);
    expect(resumirDemanda(serie)).toEqual({
      diasValidos: 4,
      diasExcluidos: 2,
      diasConVenta: 3,
      ventaDiaria: 5.25,
      desviacion: expect.any(Number),
    });
  });

  test('CP-CALC-09: los días con stock y sin venta cuentan como 0 en d y en σ', () => {
    // 14 días con stock: vende 6 un día sí y otro no.
    const dias = diasDeMarzo(Array.from({ length: 14 }, (_, i) => (i % 2 === 0 ? [6, -6] : [0, 0])));
    const demanda = resumirDemanda(reconstruirStock({ dias, stockActual: 100 }));

    // Promediar solo los días con venta daría d = 6 y σ = 0.
    expect(demanda.ventaDiaria).toBe(3);
    expect(demanda.desviacion).toBeCloseTo(Math.sqrt((14 * 9) / 13), 10);
    expect(demanda.diasExcluidos).toBe(0);
  });

  test('CP-CALC-10: lo que viene en camino reduce lo que hay que pedir', () => {
    const parte = calcularSugerencia({ ...REFERENCIA, enCamino: 12 });
    const todo = calcularSugerencia({ ...REFERENCIA, enCamino: 23 });

    expect(parte).toMatchObject({ posicion: 24, cantidadBruta: 11, cantidadSugerida: 12 });
    expect(parte.explicacion).toMatch(
      /\nTienes 12 en stock y 12 en camino, así que te faltan 11 para llegar a 35: se sugiere pedir 12 \(2 packs de 6\)\.$/
    );
    expect(todo).toMatchObject({ posicion: 35, cantidadSugerida: 0, estado: 'SUFICIENTE' });
  });

  test('CP-CALC-11: con L = 0 (mayorista) el mínimo sugerido considera al menos un día', () => {
    const r = calcularSugerencia({ ...REFERENCIA, diasEntrega: 0 });

    // M = ⌈3 × 1 + 1,645 × 1,5 × √1⌉ = ⌈5,47⌉ = 6, y el pedido cubre solo R = 7 días:
    // S = ⌈21 + 1,645 × 1,5 × √7⌉ = ⌈27,53⌉ = 28.
    expect(r).toMatchObject({ minimoSugerido: 6, diasCobertura: 7, nivelObjetivo: 28 });
    expect(r.explicacion).toContain(
      '\nLe pides a este proveedor cada 7 días y entrega el mismo día, así que necesitas ' +
        'mercadería para 7 días.\n'
    );

    const sinProveedor = calcularSugerencia({ ...REFERENCIA, diasEntrega: 0, sinProveedor: true });
    expect(sinProveedor.explicacion).toContain(
      '\nComo no tiene proveedor habitual, se asume que pides cada 7 días y que la entrega es el ' +
        'mismo día, así que necesitas mercadería para 7 días.\n'
    );
  });

  test('CP-CALC-12: desde la serie, la sugerencia marca los días excluidos y explica el caso sin proveedor', () => {
    // Vendió 2 diarios durante 15 días, estuvo 2 días sin stock y hoy recibió 20 y vendió 3.
    const dias = diasDeMarzo([...Array.from({ length: 15 }, () => [2, -2]), [0, 0], [0, 0]]);

    const r = sugerirProducto({
      dias,
      netoPosterior: 17,
      stockActual: 17,
      frecuenciaPedidoDias: 7,
      diasEntrega: 1,
      sinProveedor: true,
    });

    expect(r).toMatchObject({
      diasValidos: 15,
      diasExcluidos: 2,
      ventaDiaria: 2,
      desviacion: 0,
      nivelObjetivo: 16,
      cantidadSugerida: 0,
      estado: 'SUFICIENTE',
      avisos: ['DIAS_EXCLUIDOS'],
    });
    expect(r.explicacion.split('\n')).toEqual([
      'En los últimos 17 días vendiste en promedio 2,0 unidades al día, sin contar 2 días en que ' +
        'estuvo agotado.',
      'Como no tiene proveedor habitual, se asume que pides cada 7 días y que la entrega demora ' +
        '1 día, así que necesitas mercadería para 8 días.',
      'En esos 8 días esperas vender 16 unidades, así que necesitas 16; no se suma reserva porque ' +
        'vendes lo mismo todos los días.',
      'Tienes 17 en stock, suficiente para cubrir las 16 que necesitas, así que no hace falta pedir.',
    ]);
  });

  test('CP-CALC-13: cada nivel de servicio usa su factor z y uno fuera de la tabla se rechaza', () => {
    expect([0.9, 0.95, 0.97, 0.98, 0.99].map((nivel) => factorZ(nivel))).toEqual([
      1.282, 1.645, 1.881, 2.054, 2.326,
    ]);
    expect(factorZ('0.90')).toBe(1.282);
    expect(() => factorZ(0.93)).toThrow(RangeError);
  });

  test('CP-CALC-14: el redondeo hacia arriba no arrastra el error de punto flotante', () => {
    // 58 ventas en 14 días por 7 días da 29,000000000000004 en punto flotante.
    const ventaDiaria = 58 / 14;
    expect(ventaDiaria * 7).not.toBe(29);

    const r = calcularSugerencia({
      ...REFERENCIA,
      demanda: conDemanda({ diasValidos: 14, diasConVenta: 14, ventaDiaria, desviacion: 0 }),
      diasEntrega: 0,
      stockActual: 0,
      unidadCompra: 1,
    });

    // Con Math.ceil directo el nivel objetivo sería 30.
    expect(r.nivelObjetivo).toBe(29);
    expect(r.minimoSugerido).toBe(5);
    expect(techo(34.4025)).toBe(35);
  });

  test('CP-CALC-15: con uno o ningún día válido no se calcula σ y el estado es SIN_HISTORIAL', () => {
    // Un solo día con venta: d se puede mostrar, σ (con n − 1) no existe.
    const unDia = sugerirProducto({
      dias: diasDeMarzo([[2, -2]]),
      stockActual: 8,
      frecuenciaPedidoDias: 7,
      diasEntrega: 1,
    });
    // Dos días sin stock en todo el día: no queda ningún día válido.
    const sinStock = sugerirProducto({
      dias: diasDeMarzo([
        [0, 0],
        [0, 0],
      ]),
      stockActual: 0,
      frecuenciaPedidoDias: 7,
      diasEntrega: 1,
    });

    expect(unDia).toMatchObject({
      estado: 'SIN_HISTORIAL',
      diasValidos: 1,
      ventaDiaria: 2,
      desviacion: null,
    });
    expect(unDia.explicacion).toBe(
      'Solo hay 1 día con stock para calcular la venta promedio y se necesitan al menos 14: ' +
        'decide la cantidad a mano.\n' +
        'Como referencia, ese día vendiste 2 unidades.'
    );
    expect(sinStock).toMatchObject({
      estado: 'SIN_HISTORIAL',
      diasValidos: 0,
      diasExcluidos: 2,
      ventaDiaria: null,
      desviacion: null,
      avisos: ['DIAS_EXCLUIDOS'],
    });
    expect(sinStock.explicacion).toBe(
      'Estuvo agotado los últimos 2 días, así que no hay ventas para calcular: decide la cantidad ' +
        'a mano.'
    );
  });

  test('CP-CALC-16: los textos usan singular cuando corresponde', () => {
    const r = calcularSugerencia({
      ...REFERENCIA,
      demanda: conDemanda({ ventaDiaria: 1, desviacion: 0 }),
      frecuenciaPedidoDias: 1,
      diasEntrega: 0,
      stockActual: 0,
      unidadCompra: 1,
    });

    expect(r.explicacion.split('\n')).toEqual([
      'En los últimos 28 días vendiste en promedio 1,0 unidades al día.',
      'Le pides a este proveedor todos los días y entrega el mismo día, así que necesitas ' +
        'mercadería para 1 día.',
      'En ese día esperas vender 1 unidad, así que necesitas 1; no se suma reserva porque vendes ' +
        'lo mismo todos los días.',
      'Tienes 0 en stock, así que te falta 1 para llegar a 1: se sugiere pedir 1.',
    ]);

    const conUna = calcularSugerencia({
      ...REFERENCIA,
      demanda: conDemanda({ ventaDiaria: 1, desviacion: 0 }),
      frecuenciaPedidoDias: 1,
      diasEntrega: 0,
      stockActual: 1,
      unidadCompra: 1,
    });
    expect(conUna.explicacion).toMatch(
      /\nTienes 1 en stock, suficiente para cubrir la unidad que necesitas, así que no hace falta pedir\.$/
    );
  });
});

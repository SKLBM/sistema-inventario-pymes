'use strict';

const reposicion = require('../config/reposicion');

/**
 * Cálculo de la sugerencia de compra. Son funciones puras, sin base de datos,
 * para poder probarlas de forma aislada.
 *
 * Revisión periódica por proveedor: cada R días se le hace un pedido, que llega
 * L días después, así que cada pedido debe cubrir R + L días.
 *
 *   Stock de seguridad  SS = z × σ × √(R + L)
 *   Nivel objetivo      S  = d × (R + L) + SS, hacia arriba (tope d × vida útil)
 *   Posición            P  = stock actual + en camino
 *   Cantidad bruta      Qb = S − P
 *   Cantidad sugerida   Q  = 0 si Qb ≤ 0; si no, Qb hacia arriba al múltiplo del pack
 *   Mínimo sugerido     M  = d × L' + z × σ × √L', hacia arriba, con L' = máx(L, 1)
 *
 * d y σ salen de la serie diaria de ventas (resumirDemanda). El método completo
 * está en docs/modulo-sugerencia-compra.md.
 */

const decimal = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const hastaUnDecimal = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 });
const entero = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 });

const plural = (cantidad, singular, varios) => (cantidad === 1 ? singular : varios);
const nDias = (n) => `${entero.format(n)} ${plural(n, 'día', 'días')}`;
const nUnidades = (n) => `${hastaUnDecimal.format(n)} ${plural(n, 'unidad', 'unidades')}`;

/** Factor z del nivel de servicio. Solo se admiten los niveles de la tabla. */
function factorZ(nivelServicio) {
  const z = reposicion.factoresZ.get(Number(nivelServicio));
  if (z === undefined) {
    throw new RangeError(`Nivel de servicio no admitido: ${nivelServicio}.`);
  }
  return z;
}

/**
 * Redondea hacia arriba sin arrastrar el error de punto flotante: 58 ventas en
 * 14 días por 7 días da 29,000000000000004, que debe quedar en 29 y no en 30.
 */
function techo(valor) {
  return Math.ceil(Number(valor.toFixed(9)));
}

/**
 * Reconstruye el stock al inicio y al cierre de cada día de la ventana. Parte
 * del stock actual, le descuenta lo que se movió de hoy en adelante y retrocede
 * día a día restando el neto de cada uno, con movimientos de cualquier motivo.
 *
 * @param {object} entrada
 * @param {Array<{dia: string, venta: number, neto: number}>} entrada.dias  En orden cronológico
 * @param {number} entrada.stockActual
 * @param {number} [entrada.netoPosterior]  Neto de los movimientos de hoy en adelante
 */
function reconstruirStock({ dias, stockActual, netoPosterior = 0 }) {
  const serie = new Array(dias.length);
  let cierre = stockActual - netoPosterior;
  for (let i = dias.length - 1; i >= 0; i -= 1) {
    const inicio = cierre - dias[i].neto;
    serie[i] = { ...dias[i], stockInicio: inicio, stockCierre: cierre };
    cierre = inicio;
  }
  return serie;
}

/**
 * Demanda censurada: el día queda fuera si el producto estuvo sin stock todo el
 * día, es decir, empezó y terminó en cero y no vendió nada. Si vendió, tuvo
 * stock en algún momento (llegó mercadería y se agotó), así que el día cuenta.
 */
const sinStockTodoElDia = (dia) => dia.stockInicio <= 0 && dia.stockCierre <= 0 && dia.venta === 0;

/**
 * Resume la demanda de la serie: días válidos y excluidos, días con venta,
 * venta diaria promedio (d) y desviación estándar muestral (σ, con n − 1).
 * Los días válidos sin venta cuentan como 0.
 */
function resumirDemanda(serie) {
  const validos = serie.filter((dia) => !sinStockTodoElDia(dia));
  const n = validos.length;
  const ventaDiaria = n > 0 ? validos.reduce((suma, dia) => suma + dia.venta, 0) / n : null;
  const desviacion =
    n > 1
      ? Math.sqrt(validos.reduce((suma, dia) => suma + (dia.venta - ventaDiaria) ** 2, 0) / (n - 1))
      : null;

  return {
    diasValidos: n,
    diasExcluidos: serie.length - n,
    diasConVenta: validos.filter((dia) => dia.venta > 0).length,
    ventaDiaria,
    desviacion,
  };
}

/**
 * Calcula la sugerencia de un producto a partir de su demanda.
 *
 * Estado, en este orden: SIN_HISTORIAL si hay menos días válidos que el mínimo
 * (no se calcula Q y el usuario decide a mano); SIN_ROTACION si d = 0; PEDIR si
 * Q > 0 y SUFICIENTE si Q = 0. Los avisos pueden convivir con el estado.
 */
function calcularSugerencia({
  demanda,
  frecuenciaPedidoDias,
  diasEntrega,
  nivelServicio = reposicion.nivelServicio,
  stockActual,
  enCamino = 0,
  unidadCompra = 1,
  vidaUtilDias = null,
  sinProveedor = false,
  minDiasValidos = reposicion.minDiasValidos,
}) {
  const { diasValidos, diasExcluidos, diasConVenta, ventaDiaria, desviacion } = demanda;
  const cobertura = frecuenciaPedidoDias + diasEntrega;
  const z = factorZ(nivelServicio);
  const posicion = stockActual + enCamino;
  const avisos = [];

  const base = {
    diasValidos,
    diasExcluidos,
    diasConVenta,
    minDiasValidos,
    ventaDiaria,
    desviacion,
    frecuenciaPedidoDias,
    diasEntrega,
    diasCobertura: cobertura,
    nivelServicio: Number(nivelServicio),
    z,
    stockActual,
    enCamino,
    posicion,
    unidadCompra,
    vidaUtilDias,
    sinProveedor,
  };

  if (diasValidos < minDiasValidos) {
    if (diasExcluidos > 0) avisos.push('DIAS_EXCLUIDOS');
    return conExplicacion({
      ...base,
      stockSeguridad: null,
      nivelObjetivoSinTope: null,
      topeVencimiento: null,
      nivelObjetivo: null,
      cantidadBruta: null,
      cantidadSugerida: null,
      packs: null,
      minimoSugerido: null,
      estado: 'SIN_HISTORIAL',
      avisos,
    });
  }

  // σ existe desde 2 días válidos; el 0 solo cubre un mínimo configurado en 1.
  const sigma = desviacion ?? 0;
  const stockSeguridad = z * sigma * Math.sqrt(cobertura);
  const nivelObjetivoSinTope = techo(ventaDiaria * cobertura + stockSeguridad);
  // Perecibles: no tiene sentido tener más de lo que se vende antes de que venza.
  const topeVencimiento = vidaUtilDias ? techo(ventaDiaria * vidaUtilDias) : null;
  const limitado = topeVencimiento !== null && nivelObjetivoSinTope > topeVencimiento;
  const nivelObjetivo = limitado ? topeVencimiento : nivelObjetivoSinTope;

  const cantidadBruta = nivelObjetivo - posicion;
  const cantidadSugerida =
    cantidadBruta <= 0 ? 0 : techo(cantidadBruta / unidadCompra) * unidadCompra;

  // El mínimo debe cubrir lo que se vende mientras llega el pedido; con L = 0
  // (mayorista) se considera al menos un día.
  const entregaMinima = Math.max(diasEntrega, 1);
  const minimoSugerido = techo(
    ventaDiaria * entregaMinima + z * sigma * Math.sqrt(entregaMinima)
  );

  let estado;
  if (ventaDiaria === 0) estado = 'SIN_ROTACION';
  else if (cantidadSugerida > 0) estado = 'PEDIR';
  else estado = 'SUFICIENTE';

  if (diasConVenta > 0 && diasValidos / diasConVenta > 2) avisos.push('VENTA_ESPORADICA');
  if (limitado) avisos.push('LIMITADO_POR_VENCIMIENTO');
  if (diasExcluidos > 0) avisos.push('DIAS_EXCLUIDOS');

  return conExplicacion({
    ...base,
    stockSeguridad,
    nivelObjetivoSinTope,
    topeVencimiento,
    nivelObjetivo,
    cantidadBruta,
    cantidadSugerida,
    packs: cantidadSugerida / unidadCompra,
    minimoSugerido,
    estado,
    avisos,
  });
}

const conExplicacion = (resultado) => ({ ...resultado, explicacion: explicar(resultado) });

/**
 * Explicación para el administrador, en español de Chile y con coma decimal.
 * Va una idea por línea (separadas por "\n"), en el orden en que se razona:
 * cuánto se vende, para cuántos días hay que tener mercadería, cuánto se
 * necesita y qué falta. Por ejemplo:
 *
 *   En los últimos 28 días vendiste en promedio 3,0 unidades al día.
 *   Le pides a este proveedor cada 7 días y demora 2 días en entregar, así que
 *     necesitas mercadería para 9 días.
 *   En esos 9 días esperas vender 27 unidades; sumando 7,4 de reserva por si
 *     vendes más de lo normal, necesitas 35 (redondeado hacia arriba).
 *   Tienes 12 en stock, así que te faltan 23 para llegar a 35: se sugiere pedir
 *     24 (4 packs de 6).
 */
function explicar(r) {
  const lineas = [];

  if (r.estado === 'SIN_HISTORIAL') {
    lineas.push(...explicarSinHistorial(r));
  } else if (r.estado === 'SIN_ROTACION') {
    const periodo =
      r.diasExcluidos > 0
        ? `en los ${nDias(r.diasValidos)} que tuvo stock de los últimos ${entero.format(r.diasValidos + r.diasExcluidos)}`
        : `en los últimos ${nDias(r.diasValidos)}`;
    lineas.push(`No se vendió nada ${periodo}, así que no se sugiere pedir.`);
  } else {
    lineas.push(explicarVenta(r), explicarCobertura(r), explicarNivel(r), explicarPosicion(r));
  }

  if (r.avisos.includes('VENTA_ESPORADICA')) {
    const conStock = r.diasExcluidos > 0 ? ' con stock' : '';
    lineas.push(
      `Atención: solo hubo ventas en ${entero.format(r.diasConVenta)} de los ` +
        `${nDias(r.diasValidos)}${conStock}, así que esta sugerencia es menos confiable.`
    );
  }

  return lineas.join('\n');
}

/** Sin días suficientes no hay cálculo: se dice por qué y se da la venta como referencia. */
function explicarSinHistorial(r) {
  if (r.diasValidos === 0) {
    if (r.diasExcluidos === 0) {
      return ['Todavía no tiene ventas registradas para calcular: decide la cantidad a mano.'];
    }
    const periodo = r.diasExcluidos === 1 ? 'el último día' : `los últimos ${nDias(r.diasExcluidos)}`;
    return [`Estuvo agotado ${periodo}, así que no hay ventas para calcular: decide la cantidad a mano.`];
  }

  const lineas = [
    `Solo hay ${nDias(r.diasValidos)} con stock para calcular la venta promedio y se necesitan ` +
      `al menos ${entero.format(r.minDiasValidos)}: decide la cantidad a mano.`,
  ];
  if (r.diasExcluidos > 0) {
    lineas.push(`No se contaron ${nDias(r.diasExcluidos)} en que estuvo agotado.`);
  }
  lineas.push(
    r.diasValidos === 1
      ? `Como referencia, ese día vendiste ${nUnidades(r.ventaDiaria)}.`
      : `Como referencia, en esos ${nDias(r.diasValidos)} vendiste en promedio ` +
          `${decimal.format(r.ventaDiaria)} unidades al día.`
  );
  return lineas;
}

/** "En los últimos 28 días vendiste en promedio 3,0 unidades al día." */
function explicarVenta(r) {
  const venta =
    `En los últimos ${nDias(r.diasValidos + r.diasExcluidos)} vendiste en promedio ` +
    `${decimal.format(r.ventaDiaria)} unidades al día`;
  return r.diasExcluidos > 0
    ? `${venta}, sin contar ${nDias(r.diasExcluidos)} en que estuvo agotado.`
    : `${venta}.`;
}

/** "Le pides a este proveedor cada 7 días y demora 2 días en entregar, así que …" */
function explicarCobertura(r) {
  const cada = r.frecuenciaPedidoDias === 1 ? 'todos los días' : `cada ${nDias(r.frecuenciaPedidoDias)}`;
  let supuesto;
  if (r.sinProveedor) {
    const entrega =
      r.diasEntrega === 0 ? 'la entrega es el mismo día' : `la entrega demora ${nDias(r.diasEntrega)}`;
    supuesto = `Como no tiene proveedor habitual, se asume que pides ${cada} y que ${entrega}`;
  } else {
    const entrega =
      r.diasEntrega === 0 ? 'entrega el mismo día' : `demora ${nDias(r.diasEntrega)} en entregar`;
    supuesto = `Le pides a este proveedor ${cada} y ${entrega}`;
  }
  return `${supuesto}, así que necesitas mercadería para ${nDias(r.diasCobertura)}.`;
}

/** "En esos 9 días esperas vender 27 unidades; sumando 7,4 de reserva …, necesitas 35 …" */
function explicarNivel(r) {
  const enEsos = r.diasCobertura === 1 ? 'En ese día' : `En esos ${nDias(r.diasCobertura)}`;
  // Se muestra con un decimal y el singular se decide con ese valor (0,96 se lee "1 unidad").
  const demandaCobertura = Math.round(r.ventaDiaria * r.diasCobertura * 10) / 10;
  const necesitas = entero.format(r.nivelObjetivoSinTope);

  let texto =
    r.stockSeguridad === 0
      ? `${enEsos} esperas vender ${nUnidades(demandaCobertura)}, así que necesitas ${necesitas}; ` +
        'no se suma reserva porque vendes lo mismo todos los días.'
      : `${enEsos} esperas vender ${nUnidades(demandaCobertura)}; sumando ` +
        `${decimal.format(r.stockSeguridad)} de reserva por si vendes más de lo normal, ` +
        `necesitas ${necesitas} (redondeado hacia arriba).`;

  if (r.avisos.includes('LIMITADO_POR_VENCIMIENTO')) {
    texto +=
      ` Como el producto dura ${nDias(r.vidaUtilDias)}, se limita a ${entero.format(r.nivelObjetivo)}, ` +
      'que es lo que alcanzas a vender antes de que venza.';
  }
  return texto;
}

/** "Tienes 12 en stock, así que te faltan 23 para llegar a 35: se sugiere pedir 24 (4 packs de 6)." */
function explicarPosicion(r) {
  const enCamino = r.enCamino > 0 ? ` y ${entero.format(r.enCamino)} en camino` : '';
  const tienes = `Tienes ${entero.format(r.stockActual)} en stock${enCamino}`;
  const nivel = entero.format(r.nivelObjetivo);

  if (r.cantidadSugerida === 0) {
    const cubre = r.nivelObjetivo === 1 ? 'la unidad' : `las ${nivel}`;
    return `${tienes}, suficiente para cubrir ${cubre} que necesitas, así que no hace falta pedir.`;
  }

  const packs =
    r.unidadCompra > 1
      ? ` (${entero.format(r.packs)} ${plural(r.packs, 'pack', 'packs')} de ${entero.format(r.unidadCompra)})`
      : '';
  let texto =
    `${tienes}, así que te ${plural(r.cantidadBruta, 'falta', 'faltan')} ` +
    `${entero.format(r.cantidadBruta)} para llegar a ${nivel}: ` +
    `se sugiere pedir ${entero.format(r.cantidadSugerida)}${packs}.`;

  // Redondear al pack puede dejar algo sobre el tope por vencimiento.
  const sobreTope = r.posicion + r.cantidadSugerida - r.nivelObjetivo;
  if (r.avisos.includes('LIMITADO_POR_VENCIMIENTO') && sobreTope > 0) {
    texto +=
      ` Al pedir packs completos quedarías con ${nUnidades(sobreTope)} más de lo que alcanzas a ` +
      'vender antes de que venza.';
  }
  return texto;
}

/**
 * Sugerencia de un producto a partir de su serie diaria: reconstruye el stock,
 * resume la demanda y calcula la cantidad. Es lo que usa el endpoint.
 */
function sugerirProducto({ dias = [], netoPosterior = 0, stockActual, ...parametros }) {
  const serie = reconstruirStock({ dias, stockActual, netoPosterior });
  return calcularSugerencia({ ...parametros, stockActual, demanda: resumirDemanda(serie) });
}

module.exports = {
  factorZ,
  techo,
  reconstruirStock,
  resumirDemanda,
  calcularSugerencia,
  sugerirProducto,
};

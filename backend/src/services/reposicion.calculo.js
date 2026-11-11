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
 * Explicación en español de Chile, con coma decimal. Por ejemplo: "Vendes 3,0
 * al día (28 días con stock). Pides cada 7 días y el proveedor demora 2, así que
 * el pedido debe cubrir 9 días: 27 unidades más 7,4 de seguridad, redondeado a
 * 35. Tienes 12 y 0 en camino, faltan 23: se sugieren 24 (4 packs de 6)."
 */
function explicar(r) {
  const partes = [];

  if (r.estado === 'SIN_HISTORIAL') {
    if (r.diasValidos === 0) {
      partes.push('Todavía no hay días con stock en la ventana: decide la cantidad a mano.');
    } else {
      partes.push(
        `Solo hay ${r.diasValidos} ${plural(r.diasValidos, 'día', 'días')} con stock en la ` +
          `ventana y se necesitan ${r.minDiasValidos} para estimar la venta: decide la cantidad a mano.`,
        r.diasValidos === 1
          ? `Ese día vendiste ${decimal.format(r.ventaDiaria)}.`
          : `En esos días vendiste ${decimal.format(r.ventaDiaria)} al día.`
      );
    }
  } else if (r.estado === 'SIN_ROTACION') {
    partes.push(
      `No registra ventas en los ${r.diasValidos} días con stock de la ventana, así que no se ` +
        'sugiere comprar.'
    );
  } else {
    partes.push(
      `Vendes ${decimal.format(r.ventaDiaria)} al día (${r.diasValidos} días con stock).`,
      `${explicarCobertura(r)}.`,
      explicarPosicion(r)
    );
  }

  if (r.avisos.includes('VENTA_ESPORADICA')) {
    partes.push(
      `Ojo: vendió solo ${r.diasConVenta} de ${r.diasValidos} días, así que la sugerencia es ` +
        'menos confiable.'
    );
  }
  if (r.avisos.includes('DIAS_EXCLUIDOS')) {
    partes.push(
      `Se dejaron fuera ${r.diasExcluidos} ${plural(r.diasExcluidos, 'día', 'días')} en que no ` +
        'hubo stock.'
    );
  }

  return partes.join(' ');
}

/** "Pides cada 7 días y el proveedor demora 2, así que el pedido debe cubrir 9 días: …" */
function explicarCobertura(r) {
  const frecuencia =
    r.frecuenciaPedidoDias === 1 ? 'pides todos los días' : `pides cada ${r.frecuenciaPedidoDias} días`;
  const entrega =
    r.diasEntrega === 0 ? 'el proveedor entrega el mismo día' : `el proveedor demora ${r.diasEntrega}`;
  const supuesto = r.sinProveedor
    ? `Sin proveedor habitual se asume que ${frecuencia} y que ${entrega}`
    : `${frecuencia.charAt(0).toUpperCase()}${frecuencia.slice(1)} y ${entrega}`;

  // El singular se decide con el valor que se muestra (0,96 se lee "1 unidad").
  const demandaCobertura = Math.round(r.ventaDiaria * r.diasCobertura * 10) / 10;
  const unidades = `${hastaUnDecimal.format(demandaCobertura)} ${plural(demandaCobertura, 'unidad', 'unidades')}`;
  const seguridad =
    r.stockSeguridad === 0
      ? `${unidades}, sin stock de seguridad porque la venta no varía`
      : `${unidades} más ${decimal.format(r.stockSeguridad)} de seguridad`;

  let texto =
    `${supuesto}, así que el pedido debe cubrir ${r.diasCobertura} ` +
    `${plural(r.diasCobertura, 'día', 'días')}: ${seguridad}, redondeado a ${entero.format(r.nivelObjetivoSinTope)}`;
  if (r.avisos.includes('LIMITADO_POR_VENCIMIENTO')) {
    texto +=
      `, pero como dura ${r.vidaUtilDias} ${plural(r.vidaUtilDias, 'día', 'días')} se limita a ` +
      entero.format(r.nivelObjetivo);
  }
  return texto;
}

/** "Tienes 12 y 0 en camino, faltan 23: se sugieren 24 (4 packs de 6)." */
function explicarPosicion(r) {
  const tienes = `Tienes ${entero.format(r.stockActual)} y ${entero.format(r.enCamino)} en camino`;
  if (r.cantidadSugerida === 0) {
    return `${tienes}, que alcanzan: no hace falta pedir.`;
  }

  const packs =
    r.unidadCompra > 1
      ? ` (${entero.format(r.packs)} ${plural(r.packs, 'pack', 'packs')} de ${entero.format(r.unidadCompra)})`
      : '';
  let texto =
    `${tienes}, ${plural(r.cantidadBruta, 'falta', 'faltan')} ${entero.format(r.cantidadBruta)}: ` +
    `${plural(r.cantidadSugerida, 'se sugiere', 'se sugieren')} ${entero.format(r.cantidadSugerida)}${packs}.`;

  // Redondear al pack puede dejar algo sobre el tope por vencimiento.
  const sobreTope = r.posicion + r.cantidadSugerida - r.nivelObjetivo;
  if (r.avisos.includes('LIMITADO_POR_VENCIMIENTO') && sobreTope > 0) {
    texto +=
      ` Redondear al pack deja ${sobreTope} ${plural(sobreTope, 'unidad', 'unidades')} sobre ` +
      'el tope por vencimiento.';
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

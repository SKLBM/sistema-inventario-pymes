'use strict';

const { query } = require('../config/db');
const reposicion = require('../config/reposicion');
const calculo = require('./reposicion.calculo');
const { obtenerProveedor } = require('./catalogo.service');

/**
 * Sugerencia de compra. El cálculo vive en reposicion.calculo.js; aquí se
 * consultan, de una vez para todos los productos, los datos que necesita (sin
 * consultas N+1) y se arma la respuesta agrupada por proveedor.
 */

const SIN_PROVEEDOR = 'Sin proveedor';

// d, σ y SS se calculan con todos sus decimales y se entregan con cuatro.
const cuatroDecimales = (valor) => (valor === null ? null : Math.round(valor * 1e4) / 1e4);

/** Resta días a una fecha 'AAAA-MM-DD' (aritmética de calendario, sin zona horaria). */
function restarDias(fecha, dias) {
  const resultado = new Date(`${fecha}T00:00:00Z`);
  resultado.setUTCDate(resultado.getUTCDate() - dias);
  return resultado.toISOString().slice(0, 10);
}

/** Fecha de hoy en hora de Chile ('AAAA-MM-DD'), según el reloj de la base de datos. */
async function hoyEnChile() {
  const { rows } = await query(
    `SELECT to_char((NOW() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS hoy`,
    [reposicion.zonaHoraria]
  );
  return rows[0].hoy;
}

/**
 * Serie diaria de venta y neto de cada producto activo, en una sola consulta.
 *
 * - La ventana son los N días completos anteriores a `hoy`, cortados en hora de
 *   Chile con AT TIME ZONE explícito, sin depender de la zona horaria del
 *   servidor. Si el primer movimiento del producto es posterior al inicio de la
 *   ventana, la ventana parte ese día.
 * - El calendario se genera completo con generate_series: los días sin
 *   movimientos aparecen con venta y neto en 0.
 * - venta: solo salidas con motivo VENTA. neto: entradas menos salidas de
 *   cualquier motivo, para reconstruir el stock de cada día.
 * - netoPosterior: neto de hoy en adelante, que se descuenta del stock actual
 *   para obtener el stock al cierre de ayer.
 *
 * Los productos sin movimientos, o cuya ventana queda vacía porque su primer
 * movimiento es de hoy, no aparecen en el resultado.
 *
 * @param {object} filtros
 * @param {string} filtros.hoy  Fecha 'AAAA-MM-DD' en hora de Chile
 * @param {number} [filtros.ventanaDias]
 * @param {number[]|null} [filtros.idProductos]  Limita la consulta a esos productos
 * @returns {Promise<Map<number, {netoPosterior: number, dias: Array<{dia: string, venta: number, neto: number}>}>>}
 */
async function seriesDiarias({ hoy, ventanaDias = reposicion.ventanaDias, idProductos = null }) {
  const { rows } = await query(
    `WITH inicio AS (
       SELECT m.id_producto,
              GREATEST(MIN((m.fecha AT TIME ZONE $1)::date), $2::date - $3::int) AS desde
         FROM movimiento m
         JOIN producto p ON p.id_producto = m.id_producto AND p.activo
        WHERE ($4::int[] IS NULL OR m.id_producto = ANY ($4::int[]))
        GROUP BY m.id_producto
     ),
     por_dia AS (
       SELECT m.id_producto,
              (m.fecha AT TIME ZONE $1)::date AS dia,
              SUM(CASE WHEN m.tipo = 'ENTRADA' THEN m.cantidad ELSE -m.cantidad END) AS neto,
              COALESCE(SUM(m.cantidad) FILTER (WHERE m.tipo = 'SALIDA' AND m.motivo = 'VENTA'), 0)
                AS venta
         FROM movimiento m
         JOIN inicio i ON i.id_producto = m.id_producto
        WHERE (m.fecha AT TIME ZONE $1)::date >= i.desde
        GROUP BY m.id_producto, (m.fecha AT TIME ZONE $1)::date
     ),
     posterior AS (
       SELECT id_producto, SUM(neto) AS neto
         FROM por_dia
        WHERE dia >= $2::date
        GROUP BY id_producto
     )
     SELECT i.id_producto,
            to_char(c.dia, 'YYYY-MM-DD') AS dia,
            COALESCE(pd.venta, 0)::int AS venta,
            COALESCE(pd.neto, 0)::int AS neto,
            COALESCE(po.neto, 0)::int AS neto_posterior
       FROM inicio i
      CROSS JOIN LATERAL generate_series(
              i.desde::timestamp, ($2::date - 1)::timestamp, INTERVAL '1 day') AS c (dia)
       LEFT JOIN por_dia pd ON pd.id_producto = i.id_producto AND pd.dia = c.dia::date
       LEFT JOIN posterior po ON po.id_producto = i.id_producto
      ORDER BY i.id_producto, c.dia`,
    [reposicion.zonaHoraria, hoy, ventanaDias, idProductos]
  );

  const series = new Map();
  rows.forEach((fila) => {
    if (!series.has(fila.id_producto)) {
      series.set(fila.id_producto, { netoPosterior: fila.neto_posterior, dias: [] });
    }
    series.get(fila.id_producto).dias.push({ dia: fila.dia, venta: fila.venta, neto: fila.neto });
  });
  return series;
}

/**
 * Productos activos con lo que necesita el cálculo: stock, mínimo, datos de
 * compra, R y L de su proveedor habitual (si está activo) y lo que viene en
 * camino, que es la suma de lo pedido en pedidos pendientes.
 */
async function productosParaSugerencia(idProveedor) {
  const { rows } = await query(
    `SELECT p.id_producto, p.sku, p.nombre, p.stock_actual, p.stock_minimo,
            p.unidad_compra, p.vida_util_dias, p.precio_costo,
            pr.id_proveedor, pr.nombre AS proveedor,
            pr.frecuencia_pedido_dias, pr.dias_entrega,
            COALESCE(ec.en_camino, 0)::int AS en_camino
       FROM producto p
       LEFT JOIN proveedor pr ON pr.id_proveedor = p.id_proveedor AND pr.activo
       LEFT JOIN (
             SELECT d.id_producto, SUM(d.cantidad_pedida) AS en_camino
               FROM pedido_compra_detalle d
               JOIN pedido_compra pc ON pc.id_pedido = d.id_pedido
              WHERE pc.estado = 'PENDIENTE'
              GROUP BY d.id_producto
            ) ec ON ec.id_producto = p.id_producto
      WHERE p.activo
        AND ($1::int IS NULL OR p.id_proveedor = $1)
      ORDER BY pr.nombre NULLS LAST, p.nombre`,
    [idProveedor]
  );
  return rows;
}

/** Fila de la respuesta con todos los valores intermedios del cálculo. */
function filaProducto(producto, r) {
  const precioCosto = Number(producto.precio_costo);
  return {
    idProducto: producto.id_producto,
    sku: producto.sku,
    nombre: producto.nombre,
    stockActual: r.stockActual,
    enCamino: r.enCamino,
    posicion: r.posicion,
    diasValidos: r.diasValidos,
    diasExcluidos: r.diasExcluidos,
    diasConVenta: r.diasConVenta,
    ventaDiaria: cuatroDecimales(r.ventaDiaria),
    desviacion: cuatroDecimales(r.desviacion),
    frecuenciaPedidoDias: r.frecuenciaPedidoDias,
    diasEntrega: r.diasEntrega,
    diasCobertura: r.diasCobertura,
    z: r.z,
    stockSeguridad: cuatroDecimales(r.stockSeguridad),
    nivelObjetivoSinTope: r.nivelObjetivoSinTope,
    topeVencimiento: r.topeVencimiento,
    nivelObjetivo: r.nivelObjetivo,
    cantidadBruta: r.cantidadBruta,
    unidadCompra: r.unidadCompra,
    cantidadSugerida: r.cantidadSugerida,
    packs: r.packs,
    vidaUtilDias: r.vidaUtilDias,
    minimoActual: producto.stock_minimo,
    minimoSugerido: r.minimoSugerido,
    precioCosto,
    // Solo se estima el costo si el producto tiene precio de compra.
    costoEstimado:
      r.cantidadSugerida !== null && precioCosto > 0 ? r.cantidadSugerida * precioCosto : null,
    estado: r.estado,
    avisos: r.avisos,
    explicacion: r.explicacion,
  };
}

/**
 * Sugerencia de compra de los productos activos, agrupada por proveedor (los
 * sin proveedor habitual van al final, como "Sin proveedor", con R y L por
 * defecto). Usa a lo más cuatro consultas (proveedor del filtro, fecha de hoy,
 * productos y serie diaria), sin importar cuántos productos haya.
 *
 * @param {object} filtros
 * @param {number|null} [filtros.idProveedor]
 * @param {number} [filtros.ventanaDias]
 * @param {number} [filtros.nivelServicio]
 */
async function sugerencias({
  idProveedor = null,
  ventanaDias = reposicion.ventanaDias,
  nivelServicio = reposicion.nivelServicio,
} = {}) {
  if (idProveedor) {
    await obtenerProveedor(idProveedor);
  }

  const hoy = await hoyEnChile();
  const productos = await productosParaSugerencia(idProveedor);
  const series =
    productos.length > 0
      ? await seriesDiarias({ hoy, ventanaDias, idProductos: productos.map((p) => p.id_producto) })
      : new Map();

  const grupos = new Map();
  productos.forEach((producto) => {
    const sinProveedor = producto.id_proveedor === null;
    const frecuenciaPedidoDias = sinProveedor
      ? reposicion.frecuenciaPedidoDias
      : producto.frecuencia_pedido_dias;
    const diasEntrega = sinProveedor ? reposicion.diasEntrega : producto.dias_entrega;

    const resultado = calculo.sugerirProducto({
      ...series.get(producto.id_producto),
      stockActual: producto.stock_actual,
      enCamino: producto.en_camino,
      frecuenciaPedidoDias,
      diasEntrega,
      nivelServicio,
      unidadCompra: producto.unidad_compra,
      vidaUtilDias: producto.vida_util_dias,
      sinProveedor,
    });
    const fila = filaProducto(producto, resultado);

    if (!grupos.has(producto.id_proveedor)) {
      grupos.set(producto.id_proveedor, {
        idProveedor: producto.id_proveedor,
        nombre: sinProveedor ? SIN_PROVEEDOR : producto.proveedor,
        sinProveedor,
        frecuenciaPedidoDias,
        diasEntrega,
        totalUnidades: 0,
        costoEstimado: 0,
        productosSinPrecio: 0,
        productos: [],
      });
    }
    const grupo = grupos.get(producto.id_proveedor);
    grupo.productos.push(fila);
    if (fila.cantidadSugerida) {
      grupo.totalUnidades += fila.cantidadSugerida;
      if (fila.costoEstimado === null) grupo.productosSinPrecio += 1;
      else grupo.costoEstimado = Math.round((grupo.costoEstimado + fila.costoEstimado) * 100) / 100;
    }
  });

  return {
    parametros: {
      hoy,
      ventanaDias,
      ventanaDesde: restarDias(hoy, ventanaDias),
      ventanaHasta: restarDias(hoy, 1),
      nivelServicio,
      z: calculo.factorZ(nivelServicio),
      minDiasValidos: reposicion.minDiasValidos,
      zonaHoraria: reposicion.zonaHoraria,
      idProveedor,
      sinProveedor: {
        frecuenciaPedidoDias: reposicion.frecuenciaPedidoDias,
        diasEntrega: reposicion.diasEntrega,
      },
    },
    proveedores: [...grupos.values()],
  };
}

module.exports = { hoyEnChile, seriesDiarias, sugerencias };

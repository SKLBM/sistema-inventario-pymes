'use strict';

const { query } = require('../config/db');
const reposicion = require('../config/reposicion');

/**
 * Datos de la sugerencia de compra. El cálculo vive en reposicion.calculo.js;
 * aquí solo se consultan, de una vez para todos los productos, los datos que
 * necesita (sin consultas N+1).
 */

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

module.exports = { hoyEnChile, seriesDiarias };

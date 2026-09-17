'use strict';

const { query } = require('../config/db');

/**
 * Reportes de movimientos por período (vista Reportes, sección 5.5).
 * Soporta filtros por rango de fechas, categoría y tipo de movimiento.
 */
async function movimientosPorPeriodo({
  desde = null,
  hasta = null,
  idCategoria = null,
  tipo = null,
} = {}) {
  const { rows } = await query(
    `SELECT m.id_movimiento, m.fecha, m.tipo, m.motivo, m.cantidad, m.stock_resultante,
            p.sku, p.nombre AS producto, p.precio_costo,
            (m.cantidad * p.precio_costo) AS valor_movimiento,
            c.nombre AS categoria,
            u.nombre AS usuario,
            pr.nombre AS proveedor
       FROM movimiento m
       JOIN producto p ON p.id_producto = m.id_producto
       LEFT JOIN categoria c  ON c.id_categoria  = p.id_categoria
       JOIN usuario u         ON u.id_usuario    = m.id_usuario
       LEFT JOIN proveedor pr ON pr.id_proveedor = m.id_proveedor
      WHERE ($1::date IS NULL OR m.fecha >= $1::date)
        AND ($2::date IS NULL OR m.fecha < ($2::date + INTERVAL '1 day'))
        AND ($3::int  IS NULL OR p.id_categoria = $3)
        AND ($4::text IS NULL OR m.tipo = $4)
      ORDER BY m.fecha DESC`,
    [desde, hasta, idCategoria, tipo]
  );

  const totales = rows.reduce(
    (acc, fila) => {
      if (fila.tipo === 'ENTRADA') {
        acc.entradas += fila.cantidad;
        acc.unidadesIngresadas += fila.cantidad;
      } else {
        acc.salidas += fila.cantidad;
        acc.unidadesRetiradas += fila.cantidad;
      }
      return acc;
    },
    { entradas: 0, salidas: 0, unidadesIngresadas: 0, unidadesRetiradas: 0 }
  );

  return { totalRegistros: rows.length, totales, movimientos: rows };
}

/** Estado actual del inventario valorizado, agrupado por categoría. */
async function inventarioPorCategoria() {
  const { rows } = await query(
    `SELECT COALESCE(c.nombre, 'Sin categoría') AS categoria,
            COUNT(p.id_producto)::int          AS productos,
            COALESCE(SUM(p.stock_actual), 0)::int AS unidades,
            COALESCE(SUM(p.stock_actual * p.precio_costo), 0) AS valorizado,
            COUNT(*) FILTER (WHERE p.stock_actual <= p.stock_minimo)::int AS criticos
       FROM producto p
       LEFT JOIN categoria c ON c.id_categoria = p.id_categoria
      WHERE p.activo
      GROUP BY c.nombre
      ORDER BY categoria`
  );
  return rows;
}

/** Serie diaria de movimientos de los últimos N días, para el dashboard. */
async function movimientosPorDia(dias = 14) {
  const { rows } = await query(
    `SELECT d::date AS fecha,
            COALESCE(SUM(CASE WHEN m.tipo = 'ENTRADA' THEN m.cantidad END), 0)::int AS entradas,
            COALESCE(SUM(CASE WHEN m.tipo = 'SALIDA'  THEN m.cantidad END), 0)::int AS salidas
       FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, '1 day') d
       LEFT JOIN movimiento m ON m.fecha::date = d::date
      GROUP BY d
      ORDER BY d`,
    [dias]
  );
  return rows;
}

module.exports = { movimientosPorPeriodo, inventarioPorCategoria, movimientosPorDia };

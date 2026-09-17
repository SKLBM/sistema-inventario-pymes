'use strict';

const { query } = require('../config/db');
const AppError = require('../utils/AppError');

/**
 * Alertas de stock mínimo generadas por el punto de control PC5.
 * Alimentan la vista Alertas y el panel de productos críticos del dashboard.
 */
async function listar({ estado = 'ACTIVA' } = {}) {
  const { rows } = await query(
    `SELECT a.id_alerta, a.estado, a.stock_resultante, a.stock_minimo,
            a.generada_en, a.resuelta_en,
            p.id_producto, p.sku, p.nombre AS producto, p.stock_actual,
            c.nombre AS categoria
       FROM alerta a
       JOIN producto p  ON p.id_producto = a.id_producto
       LEFT JOIN categoria c ON c.id_categoria = p.id_categoria
      WHERE ($1::text IS NULL OR a.estado = $1)
      ORDER BY a.generada_en DESC`,
    [estado]
  );
  return rows;
}

/** Productos que hoy se encuentran en o bajo su stock mínimo. */
async function productosCriticos() {
  const { rows } = await query(
    'SELECT * FROM vw_productos_criticos ORDER BY faltante DESC, nombre'
  );
  return rows;
}

/**
 * Cierre manual de una alerta, para los casos en que el encargado resuelve la
 * reposición fuera del sistema.
 */
async function resolver(idAlerta) {
  const { rows } = await query(
    `UPDATE alerta SET estado = 'RESUELTA', resuelta_en = NOW()
      WHERE id_alerta = $1 AND estado = 'ACTIVA'
      RETURNING id_alerta, estado, resuelta_en`,
    [idAlerta]
  );
  if (!rows[0]) {
    throw new AppError('La alerta no existe o ya fue resuelta.', 404, 'ALERTA_NO_ENCONTRADA');
  }
  return rows[0];
}

module.exports = { listar, productosCriticos, resolver };

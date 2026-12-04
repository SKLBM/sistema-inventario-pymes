'use strict';

const { query } = require('../config/db');

/**
 * Alertas de stock mínimo generadas por el punto de control PC5.
 * Alimentan la vista Alertas y el panel de productos críticos del dashboard.
 * Se abren y se cierran solas (ver evaluarUmbral).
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
 * PC5 - Evaluación de umbral mínimo.
 *
 * Mantiene una sola alerta activa por producto mientras su stock esté en o bajo
 * el mínimo, y la cierra cuando lo supera. No hay cierre manual: la alerta
 * refleja el estado del inventario y solo se resuelve cuando este cambia.
 *
 * Se evalúa dentro de la transacción que cambió el stock o el mínimo:
 * - en cada movimiento (`idMovimiento`): la alerta abierta toma el movimiento y
 *   la fecha más recientes;
 * - al cambiar el stock mínimo del producto (sin movimiento): la alerta abierta
 *   conserva su fecha y su movimiento, y solo toma el mínimo nuevo.
 */
async function evaluarUmbral(client, { producto, stockResultante, idMovimiento = null }) {
  if (stockResultante <= producto.stock_minimo) {
    const { rows: abiertas } = await client.query(
      `SELECT id_alerta FROM alerta WHERE id_producto = $1 AND estado = 'ACTIVA' LIMIT 1`,
      [producto.id_producto]
    );

    if (abiertas.length > 0) {
      await client.query(
        `UPDATE alerta
            SET stock_resultante = $2,
                stock_minimo     = $3,
                id_movimiento    = COALESCE($4::int, id_movimiento),
                generada_en      = CASE WHEN $4::int IS NULL THEN generada_en ELSE NOW() END
          WHERE id_alerta = $1`,
        [abiertas[0].id_alerta, stockResultante, producto.stock_minimo, idMovimiento]
      );
      return {
        idAlerta: abiertas[0].id_alerta,
        estado: 'ACTIVA',
        stockResultante,
        stockMinimo: producto.stock_minimo,
        nueva: false,
      };
    }

    const { rows } = await client.query(
      `INSERT INTO alerta (id_producto, id_movimiento, stock_resultante, stock_minimo)
       VALUES ($1, $2, $3, $4)
       RETURNING id_alerta, generada_en`,
      [producto.id_producto, idMovimiento, stockResultante, producto.stock_minimo]
    );

    return {
      idAlerta: rows[0].id_alerta,
      estado: 'ACTIVA',
      generadaEn: rows[0].generada_en,
      stockResultante,
      stockMinimo: producto.stock_minimo,
      nueva: true,
    };
  }

  await cerrarAlertas(client, producto.id_producto);
  return null;
}

/** Resuelve las alertas activas del producto (stock repuesto o producto dado de baja). */
async function cerrarAlertas(client, idProducto) {
  await client.query(
    `UPDATE alerta SET estado = 'RESUELTA', resuelta_en = NOW()
      WHERE id_producto = $1 AND estado = 'ACTIVA'`,
    [idProducto]
  );
}

module.exports = { listar, productosCriticos, evaluarUmbral, cerrarAlertas };

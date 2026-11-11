'use strict';

const { query } = require('../config/db');
const AppError = require('../utils/AppError');

const SELECT_BASE = `
  SELECT p.id_producto, p.sku, p.nombre, p.precio_costo, p.stock_actual,
         p.stock_minimo, p.activo, p.creado_en,
         p.id_categoria, c.nombre AS categoria,
         (p.stock_actual <= p.stock_minimo) AS en_alerta
    FROM producto p
    LEFT JOIN categoria c ON c.id_categoria = p.id_categoria`;

/**
 * Listado del catálogo con búsqueda por nombre o SKU y filtro por categoría.
 * La búsqueda usa parámetros ligados, nunca concatenación de cadenas.
 */
async function listar({ buscar = null, idCategoria = null, soloAlertas = false } = {}) {
  const { rows } = await query(
    `${SELECT_BASE}
      WHERE p.activo = TRUE
        AND ($1::text IS NULL OR p.nombre ILIKE '%' || $1 || '%' OR p.sku ILIKE '%' || $1 || '%')
        AND ($2::int  IS NULL OR p.id_categoria = $2)
        AND ($3::bool IS FALSE OR p.stock_actual <= p.stock_minimo)
      ORDER BY p.nombre`,
    [buscar, idCategoria, soloAlertas]
  );
  return rows;
}

async function obtenerPorId(idProducto) {
  const { rows } = await query(`${SELECT_BASE} WHERE p.id_producto = $1`, [idProducto]);
  if (!rows[0]) {
    throw new AppError('El producto indicado no existe.', 404, 'PRODUCTO_NO_ENCONTRADO');
  }
  return rows[0];
}

async function crear(datos) {
  const existente = await query('SELECT 1 FROM producto WHERE UPPER(sku) = UPPER($1)', [datos.sku]);
  if (existente.rowCount > 0) {
    throw new AppError(`Ya existe un producto con el SKU ${datos.sku}.`, 409, 'SKU_DUPLICADO');
  }

  const { rows } = await query(
    `INSERT INTO producto (sku, nombre, id_categoria, precio_costo, stock_actual, stock_minimo)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id_producto`,
    [
      datos.sku,
      datos.nombre,
      datos.idCategoria ?? null,
      datos.precioCosto ?? 0,
      datos.stockActual ?? 0,
      datos.stockMinimo ?? 0,
    ]
  );
  return obtenerPorId(rows[0].id_producto);
}

/**
 * Actualiza los datos del catálogo. El stock actual no se modifica desde aquí:
 * solo puede cambiar a través de un movimiento registrado, de modo que el
 * historial explique siempre cada variación de existencias.
 *
 * Los campos omitidos conservan su valor (COALESCE). La categoría admite NULL,
 * por lo que se reemplaza solo cuando viene en la solicitud: enviarla en null
 * deja el producto sin categoría.
 */
async function actualizar(idProducto, datos) {
  await obtenerPorId(idProducto);

  if (datos.sku) {
    const duplicado = await query(
      'SELECT 1 FROM producto WHERE UPPER(sku) = UPPER($1) AND id_producto <> $2',
      [datos.sku, idProducto]
    );
    if (duplicado.rowCount > 0) {
      throw new AppError(`Ya existe otro producto con el SKU ${datos.sku}.`, 409, 'SKU_DUPLICADO');
    }
  }

  await query(
    `UPDATE producto
        SET sku          = COALESCE($2, sku),
            nombre       = COALESCE($3, nombre),
            id_categoria = CASE WHEN $4::bool THEN $5::int ELSE id_categoria END,
            precio_costo = COALESCE($6, precio_costo),
            stock_minimo = COALESCE($7, stock_minimo)
      WHERE id_producto = $1`,
    [
      idProducto,
      datos.sku ?? null,
      datos.nombre ?? null,
      datos.idCategoria !== undefined,
      datos.idCategoria ?? null,
      datos.precioCosto ?? null,
      datos.stockMinimo ?? null,
    ]
  );

  return obtenerPorId(idProducto);
}

/**
 * Baja lógica del producto. No se elimina físicamente para preservar la
 * trazabilidad de los movimientos históricos asociados.
 */
async function desactivar(idProducto) {
  await obtenerPorId(idProducto);
  await query('UPDATE producto SET activo = FALSE WHERE id_producto = $1', [idProducto]);
  return { idProducto, desactivado: true };
}

/** Indicadores del dashboard (vista Panel principal, sección 5.5). */
async function resumen() {
  const { rows } = await query(`
    SELECT
      (SELECT COUNT(*)::int FROM producto WHERE activo)                                AS total_productos,
      (SELECT COUNT(*)::int FROM vw_productos_criticos)                                AS productos_criticos,
      (SELECT COUNT(*)::int FROM movimiento WHERE fecha::date = CURRENT_DATE)          AS movimientos_hoy,
      (SELECT COUNT(*)::int FROM alerta WHERE estado = 'ACTIVA')                       AS alertas_activas,
      (SELECT COALESCE(SUM(stock_actual * precio_costo), 0) FROM producto WHERE activo) AS valor_inventario`);
  return rows[0];
}

module.exports = { listar, obtenerPorId, crear, actualizar, desactivar, resumen };

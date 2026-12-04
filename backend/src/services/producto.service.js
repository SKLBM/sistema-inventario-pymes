'use strict';

const { query, withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const auditoria = require('./auditoria.service');
const { obtenerProveedor } = require('./catalogo.service');
const { evaluarUmbral, cerrarAlertas } = require('./alerta.service');

const SELECT_BASE = `
  SELECT p.id_producto, p.sku, p.nombre, p.precio_costo, p.stock_actual,
         p.stock_minimo, p.activo, p.creado_en,
         p.id_categoria, c.nombre AS categoria,
         p.id_proveedor, pr.nombre AS proveedor, p.unidad_compra, p.vida_util_dias,
         (p.stock_actual <= p.stock_minimo) AS en_alerta
    FROM producto p
    LEFT JOIN categoria c  ON c.id_categoria  = p.id_categoria
    LEFT JOIN proveedor pr ON pr.id_proveedor = p.id_proveedor`;

// Campos que se describen en la bitácora al editar un producto. La categoría y
// el proveedor se comparan por id y se muestran por nombre.
const CAMPOS_AUDITADOS = [
  ['sku', 'SKU'],
  ['nombre', 'nombre'],
  ['id_categoria', 'categoría', 'categoria'],
  ['precio_costo', 'precio de costo'],
  ['stock_minimo', 'stock mínimo'],
  ['id_proveedor', 'proveedor habitual', 'proveedor'],
  ['unidad_compra', 'unidad de compra'],
  ['vida_util_dias', 'vida útil (días)'],
];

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
  if (datos.idProveedor) {
    await obtenerProveedor(datos.idProveedor);
  }

  const { rows } = await query(
    `INSERT INTO producto
       (sku, nombre, id_categoria, id_proveedor, precio_costo, stock_actual, stock_minimo,
        unidad_compra, vida_util_dias)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id_producto`,
    [
      datos.sku,
      datos.nombre,
      datos.idCategoria ?? null,
      datos.idProveedor ?? null,
      datos.precioCosto ?? 0,
      datos.stockActual ?? 0,
      datos.stockMinimo ?? 0,
      datos.unidadCompra ?? 1,
      datos.vidaUtilDias ?? null,
    ]
  );
  return obtenerPorId(rows[0].id_producto);
}

/**
 * Actualiza los datos del catálogo. El stock actual no se modifica desde aquí:
 * solo puede cambiar a través de un movimiento registrado, de modo que el
 * historial explique siempre cada variación de existencias.
 *
 * Los campos omitidos conservan su valor (COALESCE). Los que admiten NULL
 * —categoría, proveedor habitual y vida útil— se reemplazan solo cuando vienen
 * en la solicitud, de modo que enviarlos en null los deja vacíos. La edición,
 * incluida la de aplicar el mínimo sugerido, queda en la bitácora.
 *
 * Tras la edición se vuelve a evaluar el umbral (PC5) en la misma transacción,
 * porque pudo cambiar el stock mínimo: la alerta se abre si el stock queda en o
 * bajo el mínimo y se cierra si queda por encima.
 */
async function actualizar(idProducto, datos, ejecutor = null) {
  const antes = await obtenerPorId(idProducto);

  if (datos.sku) {
    const duplicado = await query(
      'SELECT 1 FROM producto WHERE UPPER(sku) = UPPER($1) AND id_producto <> $2',
      [datos.sku, idProducto]
    );
    if (duplicado.rowCount > 0) {
      throw new AppError(`Ya existe otro producto con el SKU ${datos.sku}.`, 409, 'SKU_DUPLICADO');
    }
  }
  if (datos.idProveedor) {
    await obtenerProveedor(datos.idProveedor);
  }

  await withTransaction(async (client) => {
    // El UPDATE bloquea la fila: un movimiento simultáneo espera, y el stock
    // devuelto es el vigente al evaluar el umbral.
    const { rows } = await client.query(
      `UPDATE producto
          SET sku            = COALESCE($2, sku),
              nombre         = COALESCE($3, nombre),
              id_categoria   = CASE WHEN $4::bool THEN $5::int ELSE id_categoria END,
              precio_costo   = COALESCE($6, precio_costo),
              stock_minimo   = COALESCE($7, stock_minimo),
              id_proveedor   = CASE WHEN $8::bool THEN $9::int ELSE id_proveedor END,
              unidad_compra  = COALESCE($10, unidad_compra),
              vida_util_dias = CASE WHEN $11::bool THEN $12::int ELSE vida_util_dias END
        WHERE id_producto = $1
        RETURNING id_producto, stock_actual, stock_minimo, activo`,
      [
        idProducto,
        datos.sku ?? null,
        datos.nombre ?? null,
        datos.idCategoria !== undefined,
        datos.idCategoria ?? null,
        datos.precioCosto ?? null,
        datos.stockMinimo ?? null,
        datos.idProveedor !== undefined,
        datos.idProveedor ?? null,
        datos.unidadCompra ?? null,
        datos.vidaUtilDias !== undefined,
        datos.vidaUtilDias ?? null,
      ]
    );
    const producto = rows[0];
    if (producto.activo) {
      await evaluarUmbral(client, { producto, stockResultante: producto.stock_actual });
    }
  });

  const despues = await obtenerPorId(idProducto);

  await auditoria.registrar({
    idUsuario: ejecutor ? ejecutor.id : null,
    evento: 'PRODUCTO_MODIFICACION',
    resultado: 'EXITOSO',
    detalle: `${despues.sku}: ${auditoria.describirCambios(antes, despues, CAMPOS_AUDITADOS)}`,
  });

  return despues;
}

/**
 * Baja lógica del producto. No se elimina físicamente para preservar la
 * trazabilidad de los movimientos históricos asociados.
 *
 * No se permite mientras el producto esté en un pedido pendiente: la recepción
 * rechaza las entradas de productos inactivos, así que ese pedido ya no podría
 * recibirse. Su alerta activa, si la tiene, se resuelve: ya no hay nada que
 * reponer.
 */
async function desactivar(idProducto, ejecutor = null) {
  const producto = await obtenerPorId(idProducto);

  const { rows: pendientes } = await query(
    `SELECT pc.id_pedido
       FROM pedido_compra pc
       JOIN pedido_compra_detalle d ON d.id_pedido = pc.id_pedido
      WHERE d.id_producto = $1 AND pc.estado = 'PENDIENTE'
      ORDER BY pc.id_pedido`,
    [idProducto]
  );
  if (pendientes.length > 0) {
    const pedidos = pendientes.map((p) => p.id_pedido);
    const lista = pedidos.map((id) => `#${id}`).join(', ');
    const mensaje =
      pedidos.length === 1
        ? `El producto ${producto.sku} está en el pedido pendiente ${lista}. Reciba o cancele ese pedido antes de darlo de baja.`
        : `El producto ${producto.sku} está en los pedidos pendientes ${lista}. Reciba o cancele esos pedidos antes de darlo de baja.`;
    throw new AppError(mensaje, 409, 'PRODUCTO_EN_PEDIDO_PENDIENTE', { pedidos });
  }

  await withTransaction(async (client) => {
    await client.query('UPDATE producto SET activo = FALSE WHERE id_producto = $1', [idProducto]);
    await cerrarAlertas(client, idProducto);
  });

  await auditoria.registrar({
    idUsuario: ejecutor ? ejecutor.id : null,
    evento: 'PRODUCTO_BAJA',
    resultado: 'EXITOSO',
    detalle: `Dio de baja el producto ${producto.sku} (${producto.nombre})`,
  });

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

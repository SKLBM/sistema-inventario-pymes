'use strict';

const { query, withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');

/**
 * Registro de movimientos de inventario.
 *
 * Este servicio concentra la lógica de negocio crítica del sistema y es el
 * módulo elegido como prototipo de mitigación de riesgo técnico (sección 5.6
 * del portafolio). Implementa los puntos de control PC4, PC5 y PC6 descritos
 * en la sección 5.1.
 */

/**
 * Registra una entrada o salida de inventario y actualiza el stock del
 * producto dentro de una única transacción.
 *
 * Secuencia de controles:
 *   PC6 - toda la operación se ejecuta en una transacción con rollback.
 *   PC4 - se bloquea la fila del producto (SELECT ... FOR UPDATE) y se verifica
 *         que una salida no deje el stock en valores negativos.
 *   PC5 - tras actualizar el stock se evalúa el umbral mínimo y, de cruzarse,
 *         se genera la alerta de reposición correspondiente.
 *
 * Toda salida lleva motivo: si no se indica, se registra como venta, que es la
 * única salida que la sugerencia de compra cuenta como demanda.
 *
 * @param {object} datos
 * @param {number} datos.idProducto
 * @param {'ENTRADA'|'SALIDA'} datos.tipo
 * @param {number} datos.cantidad
 * @param {number} datos.idUsuario  Usuario autenticado que ejecuta la operación
 * @param {number|null} datos.idProveedor
 * @param {string|null} datos.motivo
 * @param {string|null} datos.observacion
 * @param {number|null} datos.idPedido  Pedido de compra cuya recepción genera la entrada
 * @param {import('pg').PoolClient|null} [clienteExistente]  Cliente de una
 *   transacción ya abierta. Sin él, el registro abre y confirma su propia
 *   transacción, como siempre. Con él, el movimiento queda dentro de la
 *   transacción de quien llama, que decide el COMMIT o el ROLLBACK (lo usa la
 *   recepción de pedidos, que registra varias entradas como una sola operación).
 */
async function registrar(
  {
    idProducto,
    tipo,
    cantidad,
    idUsuario,
    idProveedor = null,
    motivo = null,
    observacion = null,
    idPedido = null,
  },
  clienteExistente = null
) {
  // PC6 - integridad transaccional: el movimiento, la actualización del stock y
  // la alerta se confirman juntos o se revierten por completo.
  const enTransaccion = clienteExistente
    ? (operacion) => operacion(clienteExistente)
    : withTransaction;

  return enTransaccion(async (client) => {
    // El bloqueo de fila evita que dos movimientos simultáneos sobre el mismo
    // producto lean el mismo stock y produzcan un resultado inconsistente.
    const { rows: productos } = await client.query(
      `SELECT id_producto, sku, nombre, stock_actual, stock_minimo, activo
         FROM producto
        WHERE id_producto = $1
        FOR UPDATE`,
      [idProducto]
    );
    const producto = productos[0];

    if (!producto) {
      throw new AppError('El producto indicado no existe.', 404, 'PRODUCTO_NO_ENCONTRADO');
    }
    if (!producto.activo) {
      throw new AppError(
        'No se pueden registrar movimientos sobre un producto desactivado.',
        409,
        'PRODUCTO_INACTIVO'
      );
    }

    // PC4 - verificación de stock disponible.
    if (tipo === 'SALIDA' && cantidad > producto.stock_actual) {
      throw new AppError(
        `Stock insuficiente: el producto ${producto.sku} tiene ${producto.stock_actual} unidades y se intentan retirar ${cantidad}.`,
        409,
        'PC4_STOCK_INSUFICIENTE',
        { stockActual: producto.stock_actual, cantidadSolicitada: cantidad }
      );
    }

    const stockResultante =
      tipo === 'ENTRADA' ? producto.stock_actual + cantidad : producto.stock_actual - cantidad;

    await client.query('UPDATE producto SET stock_actual = $2 WHERE id_producto = $1', [
      idProducto,
      stockResultante,
    ]);

    const motivoRegistrado = tipo === 'SALIDA' ? (motivo ?? 'VENTA') : motivo;

    const { rows: movimientos } = await client.query(
      `INSERT INTO movimiento
         (id_producto, id_usuario, id_proveedor, id_pedido, tipo, motivo, cantidad,
          stock_resultante, observacion)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id_movimiento, fecha`,
      [
        idProducto,
        idUsuario,
        tipo === 'ENTRADA' ? idProveedor : null,
        tipo === 'ENTRADA' ? idPedido : null,
        tipo,
        motivoRegistrado,
        cantidad,
        stockResultante,
        observacion,
      ]
    );
    const movimiento = movimientos[0];

    // PC5 - evaluación del umbral mínimo.
    const alerta = await evaluarUmbral(client, {
      producto,
      stockResultante,
      idMovimiento: movimiento.id_movimiento,
    });

    return {
      idMovimiento: movimiento.id_movimiento,
      fecha: movimiento.fecha,
      producto: { id: producto.id_producto, sku: producto.sku, nombre: producto.nombre },
      tipo,
      motivo: motivoRegistrado,
      cantidad,
      stockAnterior: producto.stock_actual,
      stockResultante,
      alertaGenerada: Boolean(alerta),
      alerta,
    };
  });
}

/**
 * PC5 - Evaluación de umbral mínimo.
 *
 * Compara el stock resultante con el mínimo configurado. Si lo alcanza o lo
 * cruza hacia abajo, genera una alerta activa (sin duplicarla si ya existe una
 * abierta para el producto). Si el stock vuelve por sobre el mínimo, cierra las
 * alertas que siguieran activas.
 */
async function evaluarUmbral(client, { producto, stockResultante, idMovimiento }) {
  if (stockResultante <= producto.stock_minimo) {
    const { rows: abiertas } = await client.query(
      `SELECT id_alerta FROM alerta WHERE id_producto = $1 AND estado = 'ACTIVA' LIMIT 1`,
      [producto.id_producto]
    );

    if (abiertas.length > 0) {
      await client.query(
        `UPDATE alerta SET stock_resultante = $2, id_movimiento = $3, generada_en = NOW()
          WHERE id_alerta = $1`,
        [abiertas[0].id_alerta, stockResultante, idMovimiento]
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

  await client.query(
    `UPDATE alerta SET estado = 'RESUELTA', resuelta_en = NOW()
      WHERE id_producto = $1 AND estado = 'ACTIVA'`,
    [producto.id_producto]
  );
  return null;
}

/** Historial de movimientos con filtros por producto, tipo y rango de fechas. */
async function listar({
  idProducto = null,
  tipo = null,
  desde = null,
  hasta = null,
  limite = 100,
} = {}) {
  const { rows } = await query(
    `SELECT m.id_movimiento, m.tipo, m.motivo, m.cantidad, m.stock_resultante,
            m.observacion, m.fecha, m.id_pedido,
            p.id_producto, p.sku, p.nombre AS producto,
            u.nombre AS usuario,
            pr.nombre AS proveedor
       FROM movimiento m
       JOIN producto  p  ON p.id_producto  = m.id_producto
       JOIN usuario   u  ON u.id_usuario   = m.id_usuario
       LEFT JOIN proveedor pr ON pr.id_proveedor = m.id_proveedor
      WHERE ($1::int  IS NULL OR m.id_producto = $1)
        AND ($2::text IS NULL OR m.tipo = $2)
        AND ($3::date IS NULL OR m.fecha >= $3::date)
        AND ($4::date IS NULL OR m.fecha < ($4::date + INTERVAL '1 day'))
      ORDER BY m.fecha DESC, m.id_movimiento DESC
      LIMIT $5`,
    [idProducto, tipo, desde, hasta, limite]
  );
  return rows;
}

module.exports = { registrar, listar };

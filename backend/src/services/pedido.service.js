'use strict';

const { query, withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const auditoria = require('./auditoria.service');
const movimientoService = require('./movimiento.service');
const { obtenerProveedor } = require('./catalogo.service');

/**
 * Pedidos de compra. Registran lo que se pidió a un proveedor: mientras están
 * pendientes, la sugerencia de compra los cuenta como "en camino". Al
 * recibirlos se registran las entradas con el servicio de movimientos. Nunca
 * se eliminan: se cancelan.
 */

const plural = (cantidad, singular, varios) => `${cantidad} ${cantidad === 1 ? singular : varios}`;

const SELECT_PEDIDOS = `
  SELECT pc.id_pedido, pc.estado, pc.observacion, pc.creado_en, pc.recibido_en,
         pc.id_proveedor, pr.nombre AS proveedor, u.nombre AS usuario,
         SUM(d.cantidad_pedida)::int   AS total_pedido,
         SUM(d.cantidad_recibida)::int AS total_recibido,
         json_agg(json_build_object(
           'id_detalle', d.id_detalle,
           'id_producto', d.id_producto,
           'sku', p.sku,
           'producto', p.nombre,
           'unidad_compra', p.unidad_compra,
           'cantidad_sugerida', d.cantidad_sugerida,
           'cantidad_pedida', d.cantidad_pedida,
           'cantidad_recibida', d.cantidad_recibida
         ) ORDER BY p.nombre) AS detalles
    FROM pedido_compra pc
    JOIN proveedor pr ON pr.id_proveedor = pc.id_proveedor
    JOIN usuario u    ON u.id_usuario    = pc.id_usuario
    JOIN pedido_compra_detalle d ON d.id_pedido = pc.id_pedido
    JOIN producto p   ON p.id_producto   = d.id_producto`;

const AGRUPAR_PEDIDOS = 'GROUP BY pc.id_pedido, pr.id_proveedor, u.id_usuario';

/** Pedidos con sus productos, en una sola consulta. Por defecto, los pendientes. */
async function listar({ estado = 'PENDIENTE' } = {}) {
  const { rows } = await query(
    `${SELECT_PEDIDOS}
      WHERE ($1::text IS NULL OR pc.estado = $1)
      ${AGRUPAR_PEDIDOS}
      ORDER BY pc.creado_en DESC, pc.id_pedido DESC`,
    [estado === 'TODOS' ? null : estado]
  );
  return rows;
}

async function obtenerPorId(idPedido) {
  const { rows } = await query(
    `${SELECT_PEDIDOS} WHERE pc.id_pedido = $1 ${AGRUPAR_PEDIDOS}`,
    [idPedido]
  );
  if (!rows[0]) {
    throw new AppError('El pedido indicado no existe.', 404, 'PEDIDO_NO_ENCONTRADO');
  }
  return rows[0];
}

/** Error para operar sobre un pedido que ya no está pendiente. */
function noPendiente(idPedido, estado, accion) {
  const situacion = estado === 'RECIBIDO' ? 'ya fue recibido' : 'ya fue cancelado';
  return new AppError(
    `El pedido #${idPedido} ${situacion}: solo se pueden ${accion} pedidos pendientes.`,
    409,
    'PEDIDO_NO_PENDIENTE'
  );
}

/**
 * Crea un pedido pendiente con las cantidades que confirmó el usuario,
 * guardando también la que sugirió el sistema. El pedido y sus productos se
 * graban en una sola transacción.
 */
async function crear({ idProveedor, observacion = null, detalles }, ejecutor) {
  const proveedor = await obtenerProveedor(idProveedor);
  const idsProductos = detalles.map((linea) => linea.idProducto);

  const idPedido = await withTransaction(async (client) => {
    const { rows: productos } = await client.query(
      'SELECT id_producto, sku, activo FROM producto WHERE id_producto = ANY ($1::int[])',
      [idsProductos]
    );
    const inexistentes = idsProductos.filter(
      (id) => !productos.some((producto) => producto.id_producto === id)
    );
    if (inexistentes.length > 0) {
      throw new AppError(
        `No existe el producto indicado (${inexistentes.join(', ')}).`,
        404,
        'PRODUCTO_NO_ENCONTRADO',
        { inexistentes }
      );
    }
    const inactivos = productos.filter((producto) => !producto.activo);
    if (inactivos.length > 0) {
      throw new AppError(
        `No se pueden pedir productos desactivados: ${inactivos.map((p) => p.sku).join(', ')}.`,
        409,
        'PRODUCTO_INACTIVO'
      );
    }

    const { rows } = await client.query(
      `INSERT INTO pedido_compra (id_proveedor, id_usuario, observacion)
       VALUES ($1, $2, $3)
       RETURNING id_pedido`,
      [idProveedor, ejecutor.id, observacion]
    );
    await client.query(
      `INSERT INTO pedido_compra_detalle (id_pedido, id_producto, cantidad_sugerida, cantidad_pedida)
       SELECT $1, linea.id_producto, linea.sugerida, linea.pedida
         FROM unnest($2::int[], $3::int[], $4::int[]) AS linea (id_producto, sugerida, pedida)`,
      [
        rows[0].id_pedido,
        idsProductos,
        detalles.map((linea) => linea.cantidadSugerida ?? null),
        detalles.map((linea) => linea.cantidadPedida),
      ]
    );
    return rows[0].id_pedido;
  });

  const unidades = detalles.reduce((suma, linea) => suma + linea.cantidadPedida, 0);
  await auditoria.registrar({
    idUsuario: ejecutor.id,
    evento: 'PEDIDO_ALTA',
    resultado: 'EXITOSO',
    detalle:
      `Pedido #${idPedido} a ${proveedor.nombre}: ` +
      `${plural(detalles.length, 'producto', 'productos')}, ${plural(unidades, 'unidad', 'unidades')}`,
  });

  return obtenerPorId(idPedido);
}

/**
 * Recibe un pedido pendiente. En una sola transacción registra una entrada por
 * producto con el servicio de movimientos —sube el stock, evalúa el umbral
 * mínimo y cierra las alertas— y marca el pedido como recibido. Si cualquier
 * entrada falla, no queda nada registrado.
 *
 * Las cantidades deben venir para todos los productos del pedido; un producto
 * que no llegó va en 0. Se admite recibir más de lo pedido (bonificaciones).
 */
async function recibir(idPedido, { detalles }, ejecutor) {
  const { pedido, lineas, entradas } = await withTransaction(async (client) => {
    // El bloqueo evita que dos recepciones simultáneas registren el pedido dos veces.
    const { rows: pedidos } = await client.query(
      `SELECT pc.id_pedido, pc.estado, pc.id_proveedor, pr.nombre AS proveedor
         FROM pedido_compra pc
         JOIN proveedor pr ON pr.id_proveedor = pc.id_proveedor
        WHERE pc.id_pedido = $1
        FOR UPDATE OF pc`,
      [idPedido]
    );
    if (!pedidos[0]) {
      throw new AppError('El pedido indicado no existe.', 404, 'PEDIDO_NO_ENCONTRADO');
    }
    if (pedidos[0].estado !== 'PENDIENTE') {
      throw noPendiente(idPedido, pedidos[0].estado, 'recibir');
    }

    // En orden de producto, para que las filas de producto se bloqueen siempre
    // en el mismo orden y dos recepciones distintas no se bloqueen entre sí.
    const { rows: lineasPedido } = await client.query(
      `SELECT d.id_producto, d.cantidad_pedida, p.sku
         FROM pedido_compra_detalle d
         JOIN producto p ON p.id_producto = d.id_producto
        WHERE d.id_pedido = $1
        ORDER BY d.id_producto`,
      [idPedido]
    );

    const recibidas = new Map(detalles.map((linea) => [linea.idProducto, linea.cantidadRecibida]));
    const faltantes = lineasPedido
      .filter((linea) => !recibidas.has(linea.id_producto))
      .map((linea) => linea.id_producto);
    const ajenos = detalles
      .filter((linea) => !lineasPedido.some((l) => l.id_producto === linea.idProducto))
      .map((linea) => linea.idProducto);
    if (faltantes.length > 0 || ajenos.length > 0) {
      throw new AppError(
        'Las cantidades recibidas deben corresponder a los productos del pedido.',
        422,
        'PEDIDO_DETALLE_INVALIDO',
        { faltantes, ajenos }
      );
    }
    if (![...recibidas.values()].some((cantidad) => cantidad > 0)) {
      throw new AppError(
        'No se recibió ningún producto. Si el pedido no llegó, cancélalo.',
        422,
        'PEDIDO_SIN_RECEPCION'
      );
    }

    const registradas = [];
    for (const linea of lineasPedido) {
      const cantidad = recibidas.get(linea.id_producto);
      if (cantidad > 0) {
        try {
          registradas.push(
            await movimientoService.registrar(
              {
                idProducto: linea.id_producto,
                tipo: 'ENTRADA',
                cantidad,
                motivo: 'COMPRA',
                idProveedor: pedidos[0].id_proveedor,
                idUsuario: ejecutor.id,
                observacion: `Recepción del pedido #${idPedido}`,
                idPedido,
              },
              client
            )
          );
        } catch (error) {
          if (error.codigo === 'PRODUCTO_INACTIVO') {
            throw new AppError(
              `El producto ${linea.sku} fue desactivado: déjalo en 0 para recibir el resto del pedido.`,
              409,
              'PRODUCTO_INACTIVO'
            );
          }
          throw error;
        }
      }
    }

    await client.query(
      `UPDATE pedido_compra_detalle d
          SET cantidad_recibida = r.cantidad
         FROM unnest($2::int[], $3::int[]) AS r (id_producto, cantidad)
        WHERE d.id_pedido = $1 AND d.id_producto = r.id_producto`,
      [
        idPedido,
        lineasPedido.map((linea) => linea.id_producto),
        lineasPedido.map((linea) => recibidas.get(linea.id_producto)),
      ]
    );
    await client.query(
      `UPDATE pedido_compra SET estado = 'RECIBIDO', recibido_en = NOW() WHERE id_pedido = $1`,
      [idPedido]
    );

    return { pedido: pedidos[0], lineas: lineasPedido, entradas: registradas };
  });

  const pedidas = lineas.reduce((suma, linea) => suma + linea.cantidad_pedida, 0);
  const recibidasTotal = detalles.reduce((suma, linea) => suma + linea.cantidadRecibida, 0);
  await auditoria.registrar({
    idUsuario: ejecutor.id,
    evento: 'PEDIDO_RECEPCION',
    resultado: 'EXITOSO',
    detalle:
      `Pedido #${idPedido} de ${pedido.proveedor}: recibidas ${recibidasTotal} de ` +
      `${plural(pedidas, 'unidad', 'unidades')} (${plural(entradas.length, 'ingreso', 'ingresos')})`,
  });

  return { pedido: await obtenerPorId(idPedido), entradas };
}

/**
 * Cancela un pedido pendiente: lo pedido deja de contar como en camino. El
 * UPDATE condicionado al estado evita cancelar un pedido que otra operación
 * acaba de recibir.
 */
async function cancelar(idPedido, ejecutor) {
  const { rows } = await query(
    `UPDATE pedido_compra SET estado = 'CANCELADO'
      WHERE id_pedido = $1 AND estado = 'PENDIENTE'
      RETURNING id_pedido`,
    [idPedido]
  );
  if (!rows[0]) {
    const existente = await obtenerPorId(idPedido);
    throw noPendiente(idPedido, existente.estado, 'cancelar');
  }

  const pedido = await obtenerPorId(idPedido);
  await auditoria.registrar({
    idUsuario: ejecutor.id,
    evento: 'PEDIDO_CANCELACION',
    resultado: 'EXITOSO',
    detalle:
      `Pedido #${idPedido} a ${pedido.proveedor}: cancelado con ` +
      `${plural(pedido.total_pedido, 'unidad pendiente', 'unidades pendientes')}`,
  });

  return pedido;
}

module.exports = { listar, obtenerPorId, crear, recibir, cancelar };

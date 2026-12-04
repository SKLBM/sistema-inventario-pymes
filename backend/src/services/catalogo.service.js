'use strict';

const { query, withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const auditoria = require('./auditoria.service');
const reposicion = require('../config/reposicion');

/** Categorías del catálogo. */
async function listarCategorias() {
  const { rows } = await query(
    `SELECT c.id_categoria, c.nombre, c.descripcion,
            COUNT(p.id_producto)::int AS total_productos
       FROM categoria c
       LEFT JOIN producto p ON p.id_categoria = c.id_categoria AND p.activo
      GROUP BY c.id_categoria
      ORDER BY c.nombre`
  );
  return rows;
}

async function crearCategoria({ nombre, descripcion = null }) {
  const { rows } = await query(
    'INSERT INTO categoria (nombre, descripcion) VALUES ($1, $2) RETURNING *',
    [nombre, descripcion]
  );
  return rows[0];
}

const CAMPOS_PROVEEDOR = `id_proveedor, nombre, contacto, telefono,
                          frecuencia_pedido_dias, dias_entrega`;

/**
 * Proveedores activos, con sus parámetros de revisión periódica (R y L) y la
 * cantidad de productos activos que los tienen como proveedor habitual.
 */
async function listarProveedores() {
  const { rows } = await query(
    `SELECT ${CAMPOS_PROVEEDOR},
            (SELECT COUNT(*) FROM producto p
              WHERE p.id_proveedor = proveedor.id_proveedor AND p.activo)::int AS total_productos
       FROM proveedor
      WHERE activo
      ORDER BY nombre`
  );
  return rows;
}

/** Proveedor activo por su identificador; si no existe, error 404. */
async function obtenerProveedor(idProveedor) {
  const { rows } = await query(
    `SELECT ${CAMPOS_PROVEEDOR} FROM proveedor WHERE id_proveedor = $1 AND activo`,
    [idProveedor]
  );
  if (!rows[0]) {
    throw new AppError('El proveedor indicado no existe.', 404, 'PROVEEDOR_NO_ENCONTRADO');
  }
  return rows[0];
}

async function crearProveedor({
  nombre,
  contacto = null,
  telefono = null,
  frecuenciaPedidoDias = reposicion.frecuenciaPedidoDias,
  diasEntrega = reposicion.diasEntrega,
}) {
  const { rows } = await query(
    `INSERT INTO proveedor (nombre, contacto, telefono, frecuencia_pedido_dias, dias_entrega)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [nombre, contacto, telefono, frecuenciaPedidoDias, diasEntrega]
  );
  return rows[0];
}

// Campos que se describen en la bitácora al editar un proveedor.
const CAMPOS_AUDITADOS = [
  ['nombre', 'nombre'],
  ['contacto', 'contacto'],
  ['telefono', 'teléfono'],
  ['frecuencia_pedido_dias', 'frecuencia de pedido (días)'],
  ['dias_entrega', 'días de entrega'],
];

/**
 * Edita los datos del proveedor y sus parámetros de reposición. Los campos
 * omitidos conservan su valor; contacto y teléfono se pueden vaciar enviando
 * null. La edición queda en la bitácora con el detalle de lo que cambió.
 */
async function actualizarProveedor(idProveedor, datos, ejecutor = null) {
  const antes = await obtenerProveedor(idProveedor);

  const { rows } = await query(
    `UPDATE proveedor
        SET nombre                 = COALESCE($2, nombre),
            contacto               = CASE WHEN $3::bool THEN $4::varchar ELSE contacto END,
            telefono               = CASE WHEN $5::bool THEN $6::varchar ELSE telefono END,
            frecuencia_pedido_dias = COALESCE($7, frecuencia_pedido_dias),
            dias_entrega           = COALESCE($8, dias_entrega)
      WHERE id_proveedor = $1
      RETURNING ${CAMPOS_PROVEEDOR}`,
    [
      idProveedor,
      datos.nombre ?? null,
      datos.contacto !== undefined,
      datos.contacto ?? null,
      datos.telefono !== undefined,
      datos.telefono ?? null,
      datos.frecuenciaPedidoDias ?? null,
      datos.diasEntrega ?? null,
    ]
  );
  const despues = rows[0];

  await auditoria.registrar({
    idUsuario: ejecutor ? ejecutor.id : null,
    evento: 'PROVEEDOR_MODIFICACION',
    resultado: 'EXITOSO',
    detalle: `${despues.nombre}: ${auditoria.describirCambios(antes, despues, CAMPOS_AUDITADOS)}`,
  });

  return despues;
}

/**
 * Baja lógica del proveedor: deja de listarse y no admite pedidos ni compras
 * nuevas; sus pedidos y movimientos históricos se conservan.
 *
 * - No se permite con pedidos pendientes: primero se reciben o se cancelan.
 * - Los productos que lo tenían como proveedor habitual quedan sin proveedor.
 *   Si conservaran la referencia a un proveedor inactivo, el formulario de
 *   producto no podría mostrarlo ni guardarse sin cambiarlo.
 */
async function desactivarProveedor(idProveedor, ejecutor = null) {
  const resultado = await withTransaction(async (client) => {
    const { rows: proveedores } = await client.query(
      'SELECT id_proveedor, nombre FROM proveedor WHERE id_proveedor = $1 AND activo FOR UPDATE',
      [idProveedor]
    );
    const proveedor = proveedores[0];
    if (!proveedor) {
      throw new AppError('El proveedor indicado no existe.', 404, 'PROVEEDOR_NO_ENCONTRADO');
    }

    const { rows: pendientes } = await client.query(
      `SELECT id_pedido FROM pedido_compra
        WHERE id_proveedor = $1 AND estado = 'PENDIENTE'
        ORDER BY id_pedido`,
      [idProveedor]
    );
    if (pendientes.length > 0) {
      const pedidos = pendientes.map((p) => p.id_pedido);
      const lista = pedidos.map((id) => `#${id}`).join(', ');
      const mensaje =
        pedidos.length === 1
          ? `${proveedor.nombre} tiene el pedido pendiente ${lista}. Reciba o cancele ese pedido antes de darlo de baja.`
          : `${proveedor.nombre} tiene los pedidos pendientes ${lista}. Reciba o cancele esos pedidos antes de darlo de baja.`;
      throw new AppError(mensaje, 409, 'PROVEEDOR_CON_PEDIDOS_PENDIENTES', { pedidos });
    }

    const { rows: productos } = await client.query(
      `UPDATE producto SET id_proveedor = NULL WHERE id_proveedor = $1
       RETURNING sku`,
      [idProveedor]
    );
    await client.query('UPDATE proveedor SET activo = FALSE WHERE id_proveedor = $1', [
      idProveedor,
    ]);

    return { proveedor, skus: productos.map((p) => p.sku).sort() };
  });

  const { proveedor, skus } = resultado;
  await auditoria.registrar({
    idUsuario: ejecutor ? ejecutor.id : null,
    evento: 'PROVEEDOR_BAJA',
    resultado: 'EXITOSO',
    detalle:
      `Dio de baja al proveedor ${proveedor.nombre}` +
      (skus.length > 0 ? `; quedaron sin proveedor habitual: ${skus.join(', ')}` : ''),
  });

  return {
    idProveedor: proveedor.id_proveedor,
    desactivado: true,
    productosSinProveedor: skus.length,
  };
}

module.exports = {
  listarCategorias,
  crearCategoria,
  listarProveedores,
  obtenerProveedor,
  crearProveedor,
  actualizarProveedor,
  desactivarProveedor,
};

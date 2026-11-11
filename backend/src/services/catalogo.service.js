'use strict';

const { query } = require('../config/db');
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

/** Proveedores activos, con sus parámetros de revisión periódica (R y L). */
async function listarProveedores() {
  const { rows } = await query(
    `SELECT ${CAMPOS_PROVEEDOR} FROM proveedor WHERE activo ORDER BY nombre`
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

module.exports = {
  listarCategorias,
  crearCategoria,
  listarProveedores,
  obtenerProveedor,
  crearProveedor,
  actualizarProveedor,
};

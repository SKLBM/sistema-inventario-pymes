'use strict';

const { query } = require('../config/db');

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

/** Proveedores activos. */
async function listarProveedores() {
  const { rows } = await query(
    'SELECT id_proveedor, nombre, contacto, telefono FROM proveedor WHERE activo ORDER BY nombre'
  );
  return rows;
}

async function crearProveedor({ nombre, contacto = null, telefono = null }) {
  const { rows } = await query(
    'INSERT INTO proveedor (nombre, contacto, telefono) VALUES ($1, $2, $3) RETURNING *',
    [nombre, contacto, telefono]
  );
  return rows[0];
}

module.exports = { listarCategorias, crearCategoria, listarProveedores, crearProveedor };

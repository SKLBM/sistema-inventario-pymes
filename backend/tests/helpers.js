'use strict';

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { pool } = require('../src/config/db');
const app = require('../src/app');

const PASSWORD = 'Inventario2026';

/** Deja la base de datos de pruebas en un estado conocido antes de cada caso. */
async function reiniciarBaseDatos() {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  const seed = fs.readFileSync(path.join(__dirname, '..', 'db', 'seed.sql'), 'utf8');
  await pool.query(schema);
  await pool.query(seed);
  const hash = await bcrypt.hash(PASSWORD, 10);
  await pool.query('UPDATE usuario SET password_hash = $1', [hash]);
}

/** Inicia sesión y devuelve el token JWT del usuario indicado. */
async function obtenerToken(email = 'encargado@comercio.cl', password = PASSWORD) {
  const respuesta = await request(app).post('/api/auth/login').send({ email, password });
  if (!respuesta.body.ok) {
    throw new Error(`No se pudo obtener el token: ${JSON.stringify(respuesta.body)}`);
  }
  return respuesta.body.datos.token;
}

const tokenAdmin = () => obtenerToken('admin@comercio.cl');
const tokenEncargado = () => obtenerToken('encargado@comercio.cl');

/** Lee el stock actual de un producto directamente de la base de datos. */
async function stockDe(idProducto) {
  const { rows } = await pool.query('SELECT stock_actual FROM producto WHERE id_producto = $1', [
    idProducto,
  ]);
  return rows[0] ? rows[0].stock_actual : null;
}

module.exports = {
  app,
  pool,
  request,
  PASSWORD,
  reiniciarBaseDatos,
  obtenerToken,
  tokenAdmin,
  tokenEncargado,
  stockDe,
};

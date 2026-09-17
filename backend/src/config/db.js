'use strict';

const { Pool } = require('pg');
const env = require('./env');

/**
 * Pool de conexiones a PostgreSQL.
 *
 * Todas las consultas se ejecutan de forma parametrizada ($1, $2, ...), lo que
 * evita la inyección SQL (OWASP A05 - Injection, punto de control PC3).
 */
const pool = new Pool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  ssl: env.db.ssl,
  max: 10,
  idleTimeoutMillis: 30000,
});

pool.on('error', (err) => {
  // eslint-disable-next-line no-console
  console.error('[db] Error inesperado en el pool de conexiones:', err.message);
});

/**
 * Ejecuta una consulta parametrizada.
 * @param {string} text  SQL con marcadores de posición
 * @param {Array}  params Valores de los parámetros
 */
const query = (text, params) => pool.query(text, params);

/**
 * Ejecuta un conjunto de operaciones dentro de una única transacción.
 *
 * PC6 - Integridad transaccional: garantiza que el registro del movimiento y la
 * actualización del stock ocurran como una sola unidad atómica. Ante cualquier
 * fallo parcial se revierte la operación completa (ROLLBACK).
 *
 * @param {(client: import('pg').PoolClient) => Promise<any>} callback
 */
async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resultado = await callback(client);
    await client.query('COMMIT');
    return resultado;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTransaction };

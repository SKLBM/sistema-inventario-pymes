'use strict';

const app = require('./app');
const env = require('./config/env');
const { pool } = require('./config/db');

const servidor = app.listen(env.port, () => {
  // eslint-disable-next-line no-console
  console.log(`[api] Servidor escuchando en http://localhost:${env.port} (${env.nodeEnv})`);
});

/** Cierre ordenado: se dejan de aceptar conexiones y se libera el pool. */
function apagar(senal) {
  // eslint-disable-next-line no-console
  console.log(`\n[api] ${senal} recibido, cerrando el servidor...`);
  servidor.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => apagar('SIGINT'));
process.on('SIGTERM', () => apagar('SIGTERM'));

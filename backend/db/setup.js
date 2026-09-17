'use strict';

/**
 * Prepara la base de datos: aplica el esquema, carga los datos de prueba y
 * regenera los hashes de las contraseñas iniciales.
 *
 * Uso:  npm run db:setup            (esquema + datos de prueba)
 *       npm run db:setup -- --solo-esquema
 */
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { pool } = require('../src/config/db');
const env = require('../src/config/env');

const PASSWORD_INICIAL = process.env.SEED_PASSWORD || 'Inventario2026';

async function main() {
  const soloEsquema = process.argv.includes('--solo-esquema');

  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  console.log(`[db] Esquema aplicado sobre "${env.db.database}".`);

  if (!soloEsquema) {
    const seed = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8');
    await pool.query(seed);

    // Los hashes del archivo seed.sql son de ejemplo: se regeneran aquí para
    // que la contraseña inicial funcione realmente en cualquier instalación.
    const hash = await bcrypt.hash(PASSWORD_INICIAL, 10);
    await pool.query('UPDATE usuario SET password_hash = $1', [hash]);

    const { rows } = await pool.query(
      'SELECT (SELECT COUNT(*) FROM producto)::int AS productos, (SELECT COUNT(*) FROM usuario)::int AS usuarios'
    );
    console.log(
      `[db] Datos de prueba cargados: ${rows[0].productos} productos, ${rows[0].usuarios} usuarios.`
    );
    console.log(`[db] Contraseña inicial de ambos usuarios: ${PASSWORD_INICIAL}`);
  }

  await pool.end();
}

main().catch(async (error) => {
  console.error('[db] Error durante la preparación:', error.message);
  await pool.end();
  process.exit(1);
});

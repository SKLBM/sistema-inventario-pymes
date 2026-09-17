'use strict';

/**
 * Genera un historial de movimientos de ejemplo de los últimos días.
 *
 * Sirve para tener un dashboard con datos realistas durante las demostraciones
 * al profesor guía y al comercio piloto, sin tener que registrar decenas de
 * movimientos a mano. Usa el mismo servicio que la API, de modo que las alertas
 * y el stock se calculan con la lógica real del sistema.
 *
 * Uso:  node db/demo.js [días]     (por defecto, 10 días)
 */
const { pool } = require('../src/config/db');
const movimientoService = require('../src/services/movimiento.service');

const DIAS = Number(process.argv[2]) || 10;
const MOTIVOS_SALIDA = ['VENTA', 'VENTA', 'VENTA', 'VENTA', 'MERMA'];

const azar = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const elegir = (lista) => lista[azar(0, lista.length - 1)];

async function main() {
  const { rows: productos } = await pool.query(
    'SELECT id_producto, stock_actual FROM producto WHERE activo ORDER BY id_producto'
  );
  const { rows: usuarios } = await pool.query(
    "SELECT id_usuario FROM usuario WHERE rol = 'ENCARGADO' LIMIT 1"
  );
  const { rows: proveedores } = await pool.query('SELECT id_proveedor FROM proveedor');

  if (productos.length === 0 || usuarios.length === 0) {
    throw new Error('Ejecute primero "npm run db:setup" para cargar los datos base.');
  }

  const idUsuario = usuarios[0].id_usuario;
  let generados = 0;
  let rechazados = 0;
  const idsGenerados = [];

  for (let dia = DIAS - 1; dia >= 0; dia -= 1) {
    const movimientosDelDia = azar(3, 7);

    for (let i = 0; i < movimientosDelDia; i += 1) {
      const producto = elegir(productos);
      const esEntrada = Math.random() < 0.35;

      try {
        // eslint-disable-next-line no-await-in-loop
        const resultado = await movimientoService.registrar({
          idProducto: producto.id_producto,
          tipo: esEntrada ? 'ENTRADA' : 'SALIDA',
          cantidad: esEntrada ? azar(10, 40) : azar(1, 6),
          idUsuario,
          motivo: esEntrada ? 'COMPRA' : elegir(MOTIVOS_SALIDA),
          idProveedor: esEntrada && proveedores.length ? elegir(proveedores).id_proveedor : null,
          observacion: null,
        });
        idsGenerados.push({ id: resultado.idMovimiento, dia });
        generados += 1;
      } catch {
        // Una salida puede rechazarse por stock insuficiente (PC4): es el
        // comportamiento esperado y simplemente se omite ese movimiento.
        rechazados += 1;
      }
    }
  }

  // Se reparten las fechas hacia atrás para poblar el gráfico del dashboard.
  await Promise.all(
    idsGenerados.map(({ id, dia }) =>
      pool.query(
        `UPDATE movimiento
            SET fecha = NOW() - ($2 || ' days')::interval - ($3 || ' hours')::interval
          WHERE id_movimiento = $1`,
        [id, String(dia), String(azar(0, 9))]
      )
    )
  );

  const { rows } = await pool.query(
    `SELECT (SELECT COUNT(*) FROM movimiento)::int AS movimientos,
            (SELECT COUNT(*) FROM alerta WHERE estado = 'ACTIVA')::int AS alertas`
  );

  console.log(`[demo] ${generados} movimientos generados en ${DIAS} días.`);
  console.log(`[demo] ${rechazados} salidas rechazadas por stock insuficiente (PC4).`);
  console.log(`[demo] Total en base: ${rows[0].movimientos} movimientos, ${rows[0].alertas} alertas activas.`);

  await pool.end();
}

main().catch(async (error) => {
  console.error('[demo] Error:', error.message);
  await pool.end();
  process.exit(1);
});

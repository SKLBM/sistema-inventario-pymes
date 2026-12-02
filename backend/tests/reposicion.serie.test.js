'use strict';

/**
 * Casos de prueba de la serie diaria de ventas (consulta de reposicion.service.js).
 *
 * Las bases locales están en hora de Chile, así que un corte de día ingenuo
 * pasaría igual. Por eso la sesión de PostgreSQL de este archivo se fuerza a
 * UTC: el resultado no debe depender de la zona horaria del servidor.
 */
process.env.PGOPTIONS = '-c TimeZone=UTC';

const { pool, reiniciarBaseDatos } = require('./helpers');
const movimientoService = require('../src/services/movimiento.service');
const productoService = require('../src/services/producto.service');
const { hoyEnChile, seriesDiarias } = require('../src/services/reposicion.service');

// Fecha fija para que los casos no dependan del día en que se ejecutan. En
// marzo Chile está en horario de verano (UTC−3).
const HOY = '2026-03-20';

let idUsuario;

beforeEach(async () => {
  await reiniciarBaseDatos();
  const { rows } = await pool.query(
    "SELECT id_usuario FROM usuario WHERE email = 'encargado@comercio.cl'"
  );
  idUsuario = rows[0].id_usuario;
});

afterAll(() => pool.end());

/** Producto sin stock inicial: su historial depende solo de los movimientos del caso. */
async function nuevoProducto(sku) {
  const producto = await productoService.crear({ sku, nombre: `Producto ${sku}` });
  return producto.id_producto;
}

/**
 * Registra el movimiento con el servicio, para que el stock cambie y se valide
 * igual que en la API, y luego le asigna la fecha y hora del caso.
 */
async function sembrar(idProducto, tipo, cantidad, fecha, motivo = null) {
  const { idMovimiento } = await movimientoService.registrar({
    idProducto,
    tipo,
    cantidad,
    motivo: motivo ?? (tipo === 'ENTRADA' ? 'COMPRA' : 'VENTA'),
    idUsuario,
  });
  await pool.query('UPDATE movimiento SET fecha = $2 WHERE id_movimiento = $1', [
    idMovimiento,
    fecha,
  ]);
}

describe('CP-SER — Serie diaria de ventas', () => {
  test('CP-SER-01: el calendario sale completo, con 0 en los días sin movimientos', async () => {
    const id = await nuevoProducto('SER-01');
    await sembrar(id, 'ENTRADA', 20, '2026-03-10 09:00-03');
    await sembrar(id, 'SALIDA', 3, '2026-03-12 12:00-03');
    await sembrar(id, 'SALIDA', 2, '2026-03-15 18:00-03');

    const serie = (await seriesDiarias({ hoy: HOY, ventanaDias: 28 })).get(id);

    // La ventana parte el día del primer movimiento (10 de marzo) y termina ayer.
    expect(serie.dias).toHaveLength(10);
    expect(serie.dias[0]).toEqual({ dia: '2026-03-10', venta: 0, neto: 20 });
    expect(serie.dias[2]).toEqual({ dia: '2026-03-12', venta: 3, neto: -3 });
    expect(serie.dias[5]).toEqual({ dia: '2026-03-15', venta: 2, neto: -2 });
    expect(serie.dias[9]).toEqual({ dia: '2026-03-19', venta: 0, neto: 0 });
    expect(serie.dias.filter((d) => d.venta === 0 && d.neto === 0)).toHaveLength(7);
    expect(serie.netoPosterior).toBe(0);
  });

  test('CP-SER-02: el día se corta en hora de Chile aunque la sesión de la base esté en UTC', async () => {
    const { rows } = await pool.query('SHOW TimeZone');
    expect(rows[0].TimeZone).toBe('UTC');

    const id = await nuevoProducto('SER-02');
    await sembrar(id, 'ENTRADA', 10, '2026-03-17 10:00-03');
    // 21:30 y 23:30 del 18 en Chile ya son el 19 en UTC.
    await sembrar(id, 'SALIDA', 1, '2026-03-18 21:30-03');
    await sembrar(id, 'SALIDA', 2, '2026-03-18 23:30-03');
    await sembrar(id, 'SALIDA', 3, '2026-03-19 12:00-03');

    const { dias } = (await seriesDiarias({ hoy: HOY })).get(id);

    expect(Object.fromEntries(dias.map((d) => [d.dia, d.venta]))).toEqual({
      '2026-03-17': 0,
      '2026-03-18': 3,
      '2026-03-19': 3,
    });
  });

  test('CP-SER-03: solo las ventas cuentan como demanda; las demás salidas solo mueven el stock', async () => {
    const id = await nuevoProducto('SER-03');
    await sembrar(id, 'ENTRADA', 30, '2026-03-15 09:00-03');
    await sembrar(id, 'SALIDA', 4, '2026-03-16 10:00-03', 'VENTA');
    await sembrar(id, 'SALIDA', 2, '2026-03-16 11:00-03', 'MERMA');
    await sembrar(id, 'SALIDA', 1, '2026-03-16 12:00-03', 'VENCIMIENTO');
    await sembrar(id, 'SALIDA', 3, '2026-03-16 13:00-03', 'AJUSTE');

    const { dias } = (await seriesDiarias({ hoy: HOY })).get(id);

    expect(dias.find((d) => d.dia === '2026-03-16')).toEqual({
      dia: '2026-03-16',
      venta: 4,
      neto: -10,
    });
  });

  test('CP-SER-04: la ventana toma los N días anteriores a hoy y lo de hoy en adelante va aparte', async () => {
    const id = await nuevoProducto('SER-04');
    await sembrar(id, 'ENTRADA', 50, '2026-01-10 09:00-03'); // antes de la ventana
    await sembrar(id, 'SALIDA', 5, '2026-02-20 12:00-03'); // primer día de la ventana
    await sembrar(id, 'SALIDA', 3, '2026-03-20 08:00-03'); // hoy: fuera de la ventana
    await sembrar(id, 'ENTRADA', 12, '2026-03-21 09:00-03'); // posterior a la fecha del caso

    const serie = (await seriesDiarias({ hoy: HOY, ventanaDias: 28 })).get(id);

    expect(serie.dias).toHaveLength(28);
    expect(serie.dias[0]).toEqual({ dia: '2026-02-20', venta: 5, neto: -5 });
    expect(serie.dias[27].dia).toBe('2026-03-19');
    // Se descuenta del stock actual para obtener el cierre de ayer: −3 + 12.
    expect(serie.netoPosterior).toBe(9);
  });

  test('CP-SER-05: quedan fuera los productos inactivos, los sin movimientos y los que parten hoy', async () => {
    const activo = await nuevoProducto('SER-05A');
    const inactivo = await nuevoProducto('SER-05B');
    const nuevo = await nuevoProducto('SER-05C');
    await sembrar(activo, 'ENTRADA', 5, '2026-03-18 09:00-03');
    await sembrar(inactivo, 'ENTRADA', 5, '2026-03-18 09:00-03');
    await sembrar(nuevo, 'ENTRADA', 5, '2026-03-20 09:00-03');
    await productoService.desactivar(inactivo);

    // Los 12 productos del seed no tienen movimientos.
    const series = await seriesDiarias({ hoy: HOY });
    const filtradas = await seriesDiarias({ hoy: HOY, idProductos: [nuevo, inactivo] });

    expect([...series.keys()]).toEqual([activo]);
    expect(filtradas.size).toBe(0);
  });

  test('CP-SER-06: la fecha de hoy se obtiene en hora de Chile aunque la sesión esté en UTC', async () => {
    const enChile = () =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());

    const antes = enChile();
    const hoy = await hoyEnChile();
    const despues = enChile();

    // Se aceptan ambas lecturas por si la prueba corre justo a medianoche.
    expect([antes, despues]).toContain(hoy);
  });
});

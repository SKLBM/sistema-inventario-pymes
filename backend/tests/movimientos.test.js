'use strict';

/**
 * Casos de prueba del módulo de movimientos de inventario.
 *
 * Es el módulo de mayor riesgo técnico del proyecto (sección 5.6) y concentra
 * los puntos de control PC4 (stock disponible), PC5 (umbral mínimo) y PC6
 * (integridad transaccional).
 */

const { app, pool, request, reiniciarBaseDatos, tokenEncargado, stockDe } = require('./helpers');
const { withTransaction } = require('../src/config/db');
const movimientoService = require('../src/services/movimiento.service');

let token;

beforeEach(async () => {
  await reiniciarBaseDatos();
  token = await tokenEncargado();
});

afterAll(() => pool.end());

const registrar = (cuerpo) =>
  request(app).post('/api/movimientos').set('Authorization', `Bearer ${token}`).send(cuerpo);

describe('CP-MOV — Registro de movimientos de inventario', () => {
  test('CP-MOV-01: una entrada incrementa el stock del producto', async () => {
    // Producto 1: Martillo carpintero, stock inicial 24.
    const res = await registrar({ idProducto: 1, tipo: 'ENTRADA', cantidad: 10, motivo: 'COMPRA', idProveedor: 1 });

    expect(res.status).toBe(201);
    expect(res.body.datos.stockAnterior).toBe(24);
    expect(res.body.datos.stockResultante).toBe(34);
    expect(await stockDe(1)).toBe(34);
  });

  test('CP-MOV-02: una salida descuenta el stock del producto', async () => {
    const res = await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 4, motivo: 'VENTA' });

    expect(res.status).toBe(201);
    expect(res.body.datos.stockResultante).toBe(20);
    expect(await stockDe(1)).toBe(20);
  });

  test('CP-MOV-03 (PC4): una salida mayor al stock disponible es rechazada', async () => {
    // Producto 3: stock inicial 8.
    const res = await registrar({ idProducto: 3, tipo: 'SALIDA', cantidad: 9, motivo: 'VENTA' });

    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PC4_STOCK_INSUFICIENTE');
    expect(res.body.error.detalles).toEqual({ stockActual: 8, cantidadSolicitada: 9 });
  });

  test('CP-MOV-04 (PC4): el stock no cambia cuando la salida es rechazada', async () => {
    await registrar({ idProducto: 3, tipo: 'SALIDA', cantidad: 50, motivo: 'VENTA' });

    expect(await stockDe(3)).toBe(8);
  });

  test('CP-MOV-05 (PC4): retirar exactamente todo el stock sí está permitido', async () => {
    const res = await registrar({ idProducto: 3, tipo: 'SALIDA', cantidad: 8, motivo: 'VENTA' });

    expect(res.status).toBe(201);
    expect(res.body.datos.stockResultante).toBe(0);
  });

  test('CP-MOV-06 (PC3): una cantidad igual a cero es rechazada por validación', async () => {
    const res = await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 0, motivo: 'VENTA' });

    expect(res.status).toBe(422);
    expect(res.body.error.codigo).toBe('PC3_VALIDACION');
  });

  test('CP-MOV-07 (PC3): un tipo de movimiento desconocido es rechazado', async () => {
    const res = await registrar({ idProducto: 1, tipo: 'TRASLADO', cantidad: 5 });

    expect(res.status).toBe(422);
    expect(res.body.error.detalles[0].campo).toBe('tipo');
  });

  test('CP-MOV-08 (PC5): al cruzar el umbral mínimo se genera una alerta', async () => {
    // Producto 1: stock 24, mínimo 5. Tras retirar 20 quedan 4 unidades.
    const res = await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 20, motivo: 'VENTA' });

    expect(res.status).toBe(201);
    expect(res.body.datos.alertaGenerada).toBe(true);
    expect(res.body.datos.alerta).toMatchObject({ estado: 'ACTIVA', stockResultante: 4, stockMinimo: 5, nueva: true });

    const { rows } = await pool.query(
      `SELECT * FROM alerta WHERE id_producto = 1 AND estado = 'ACTIVA'`
    );
    expect(rows).toHaveLength(1);
  });

  test('CP-MOV-09 (PC5): quedar justo en el mínimo también genera alerta', async () => {
    // Producto 1: stock 24, mínimo 5. Tras retirar 19 quedan exactamente 5.
    const res = await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 19, motivo: 'VENTA' });

    expect(res.body.datos.stockResultante).toBe(5);
    expect(res.body.datos.alertaGenerada).toBe(true);
  });

  test('CP-MOV-10 (PC5): un movimiento sobre el umbral no genera alerta', async () => {
    const res = await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 2, motivo: 'VENTA' });

    expect(res.body.datos.alertaGenerada).toBe(false);
    expect(res.body.datos.alerta).toBeNull();
  });

  test('CP-MOV-11 (PC5): la alerta no se duplica si el stock sigue bajo el mínimo', async () => {
    await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 20, motivo: 'VENTA' });
    await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 2, motivo: 'VENTA' });

    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS total FROM alerta WHERE id_producto = 1 AND estado = 'ACTIVA'`
    );
    expect(rows[0].total).toBe(1);
  });

  test('CP-MOV-12 (PC5): reponer sobre el mínimo cierra la alerta activa', async () => {
    await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 20, motivo: 'VENTA' });
    await registrar({ idProducto: 1, tipo: 'ENTRADA', cantidad: 30, motivo: 'COMPRA', idProveedor: 1 });

    const { rows } = await pool.query('SELECT estado, resuelta_en FROM alerta WHERE id_producto = 1');
    expect(rows[0].estado).toBe('RESUELTA');
    expect(rows[0].resuelta_en).not.toBeNull();
  });

  test('CP-MOV-13 (PC6): si el movimiento falla, ni el stock ni el historial cambian', async () => {
    const movimientosAntes = await pool.query('SELECT COUNT(*)::int AS total FROM movimiento');

    // El producto 99 no existe: la transacción debe revertirse por completo.
    const res = await registrar({ idProducto: 99, tipo: 'ENTRADA', cantidad: 5 });

    const movimientosDespues = await pool.query('SELECT COUNT(*)::int AS total FROM movimiento');
    expect(res.status).toBe(404);
    expect(movimientosDespues.rows[0].total).toBe(movimientosAntes.rows[0].total);
  });

  test('CP-MOV-14 (PC6): el movimiento y la actualización de stock son consistentes entre sí', async () => {
    await registrar({ idProducto: 2, tipo: 'ENTRADA', cantidad: 15, motivo: 'COMPRA', idProveedor: 2 });
    await registrar({ idProducto: 2, tipo: 'SALIDA', cantidad: 5, motivo: 'VENTA' });

    const { rows } = await pool.query(
      `SELECT p.stock_actual,
              COALESCE(SUM(CASE WHEN m.tipo = 'ENTRADA' THEN m.cantidad ELSE -m.cantidad END), 0) AS neto
         FROM producto p
         LEFT JOIN movimiento m ON m.id_producto = p.id_producto
        WHERE p.id_producto = 2
        GROUP BY p.stock_actual`
    );
    // Stock inicial 40 + 15 - 5 = 50, y el neto de movimientos debe ser +10.
    expect(rows[0].stock_actual).toBe(50);
    expect(Number(rows[0].neto)).toBe(10);
  });

  test('CP-MOV-15 (PC6): movimientos concurrentes no dejan el stock inconsistente', async () => {
    // Producto 5: stock inicial 120. Diez salidas simultáneas de 10 unidades.
    const salidas = Array.from({ length: 10 }, () =>
      registrar({ idProducto: 5, tipo: 'SALIDA', cantidad: 10, motivo: 'VENTA' })
    );
    const resultados = await Promise.all(salidas);

    expect(resultados.every((r) => r.status === 201)).toBe(true);
    expect(await stockDe(5)).toBe(20);

    const stocksResultantes = resultados.map((r) => r.body.datos.stockResultante).sort((a, b) => a - b);
    expect(stocksResultantes).toEqual([20, 30, 40, 50, 60, 70, 80, 90, 100, 110]);
  });

  test('CP-MOV-16: el historial registra el movimiento con su usuario y stock resultante', async () => {
    await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 3, motivo: 'MERMA', observacion: 'Producto dañado' });

    const res = await request(app)
      .get('/api/movimientos?idProducto=1')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.datos[0]).toMatchObject({
      tipo: 'SALIDA',
      motivo: 'MERMA',
      cantidad: 3,
      stock_resultante: 21,
      usuario: 'Encargado de inventario',
      observacion: 'Producto dañado',
    });
  });

  test('CP-MOV-17: una salida sin motivo se registra como venta', async () => {
    const res = await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 2 });

    const { rows } = await pool.query('SELECT motivo FROM movimiento WHERE id_movimiento = $1', [
      res.body.datos.idMovimiento,
    ]);
    expect(res.status).toBe(201);
    expect(res.body.datos.motivo).toBe('VENTA');
    expect(rows[0].motivo).toBe('VENTA');
  });

  test('CP-MOV-18: una salida por vencimiento se registra con su motivo', async () => {
    const res = await registrar({ idProducto: 9, tipo: 'SALIDA', cantidad: 3, motivo: 'VENCIMIENTO' });

    expect(res.status).toBe(201);
    expect(res.body.datos.motivo).toBe('VENCIMIENTO');
    expect(await stockDe(9)).toBe(45);
  });

  test('CP-MOV-19 (PC3): un motivo que no corresponde al tipo es rechazado', async () => {
    const entradaPorVenta = await registrar({ idProducto: 1, tipo: 'ENTRADA', cantidad: 5, motivo: 'VENTA' });
    const salidaPorCompra = await registrar({ idProducto: 1, tipo: 'SALIDA', cantidad: 5, motivo: 'COMPRA' });

    [entradaPorVenta, salidaPorCompra].forEach((res) => {
      expect(res.status).toBe(422);
      expect(res.body.error.detalles[0].campo).toBe('motivo');
    });
    expect(await stockDe(1)).toBe(24);
  });

  test('CP-MOV-20 (PC6): con un cliente existente, el movimiento sigue a la transacción externa', async () => {
    const { rows } = await pool.query("SELECT id_usuario FROM usuario WHERE email = 'encargado@comercio.cl'");
    const entrada = { idProducto: 1, tipo: 'ENTRADA', cantidad: 5, motivo: 'COMPRA', idUsuario: rows[0].id_usuario };

    // Si la transacción externa falla después del registro, no queda nada.
    await expect(
      withTransaction(async (client) => {
        await movimientoService.registrar(entrada, client);
        throw new Error('falla posterior al registro');
      })
    ).rejects.toThrow('falla posterior al registro');
    expect(await stockDe(1)).toBe(24);

    // Si se confirma, el movimiento y el stock quedan juntos.
    await withTransaction((client) => movimientoService.registrar(entrada, client));
    const movimientos = await pool.query('SELECT COUNT(*)::int AS total FROM movimiento WHERE id_producto = 1');
    expect(await stockDe(1)).toBe(29);
    expect(movimientos.rows[0].total).toBe(1);
  });

  test('CP-MOV-21: la base rechaza salidas sin motivo o asociadas a un pedido aunque se salte la API', async () => {
    const sinMotivo = pool.query(
      `INSERT INTO movimiento (id_producto, id_usuario, tipo, motivo, cantidad, stock_resultante)
       VALUES (1, 1, 'SALIDA', NULL, 1, 23)`
    );
    await expect(sinMotivo).rejects.toMatchObject({ constraint: 'chk_movimiento_motivo' });

    const pedido = await pool.query(
      'INSERT INTO pedido_compra (id_proveedor, id_usuario) VALUES (1, 1) RETURNING id_pedido'
    );
    const salidaConPedido = pool.query(
      `INSERT INTO movimiento (id_producto, id_usuario, id_pedido, tipo, motivo, cantidad, stock_resultante)
       VALUES (1, 1, $1, 'SALIDA', 'VENTA', 1, 23)`,
      [pedido.rows[0].id_pedido]
    );
    await expect(salidaConPedido).rejects.toMatchObject({ constraint: 'chk_movimiento_pedido' });
  });

  test('CP-MOV-22 (PC3): una compra sin proveedor es rechazada', async () => {
    const res = await registrar({ idProducto: 1, tipo: 'ENTRADA', cantidad: 5, motivo: 'COMPRA' });

    expect(res.status).toBe(422);
    expect(res.body.error.detalles).toEqual([
      { campo: 'idProveedor', mensaje: 'Debe indicar el proveedor de la compra.' },
    ]);
    expect(await stockDe(1)).toBe(24);
  });

  test('CP-MOV-23 (PC3): solo las compras llevan proveedor', async () => {
    const intentos = [
      { tipo: 'ENTRADA', motivo: 'AJUSTE' },
      { tipo: 'ENTRADA', motivo: 'DEVOLUCION' },
      { tipo: 'SALIDA', motivo: 'DEVOLUCION' },
    ];

    for (const intento of intentos) {
      const res = await registrar({ idProducto: 1, cantidad: 5, idProveedor: 1, ...intento });
      expect(res.status).toBe(422);
      expect(res.body.error.detalles).toEqual([
        { campo: 'idProveedor', mensaje: 'Solo las compras a proveedor llevan proveedor.' },
      ]);
    }
    expect(await stockDe(1)).toBe(24);
  });

  test('CP-MOV-24: un ajuste o una devolución de cliente entran sin proveedor', async () => {
    const ajuste = await registrar({ idProducto: 1, tipo: 'ENTRADA', cantidad: 2, motivo: 'AJUSTE' });
    const devolucion = await registrar({ idProducto: 1, tipo: 'ENTRADA', cantidad: 3, motivo: 'DEVOLUCION' });

    expect(ajuste.status).toBe(201);
    expect(devolucion.status).toBe(201);
    const { rows } = await pool.query(
      'SELECT motivo, id_proveedor FROM movimiento WHERE id_producto = 1 ORDER BY id_movimiento'
    );
    expect(rows).toEqual([
      { motivo: 'AJUSTE', id_proveedor: null },
      { motivo: 'DEVOLUCION', id_proveedor: null },
    ]);
    expect(await stockDe(1)).toBe(29);
  });

  test('CP-MOV-25: una compra a un proveedor inexistente o desactivado es rechazada', async () => {
    await pool.query('UPDATE proveedor SET activo = FALSE WHERE id_proveedor = 3');
    const compra = { idProducto: 1, tipo: 'ENTRADA', cantidad: 5, motivo: 'COMPRA' };

    for (const idProveedor of [99, 3]) {
      const res = await registrar({ ...compra, idProveedor });
      expect(res.status).toBe(404);
      expect(res.body.error.codigo).toBe('PROVEEDOR_NO_ENCONTRADO');
    }
    expect(await stockDe(1)).toBe(24);
  });
});

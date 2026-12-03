'use strict';

/**
 * Casos de prueba de los pedidos de compra: alta, listado, recepción (que
 * registra las entradas con el servicio de movimientos) y cancelación.
 */

const jwt = require('jsonwebtoken');
const {
  app,
  pool,
  request,
  reiniciarBaseDatos,
  tokenAdmin,
  tokenEncargado,
  stockDe,
} = require('./helpers');
const env = require('../src/config/env');

let admin;
let encargado;

beforeEach(async () => {
  await reiniciarBaseDatos();
  admin = await tokenAdmin();
  encargado = await tokenEncargado();
});

afterAll(() => pool.end());

// Pedido a Comercial El Maestro: FER-001 (stock 24) y FER-003 (stock 8, mínimo 15).
const PEDIDO = {
  idProveedor: 2,
  observacion: 'Pedido quincenal',
  detalles: [
    { idProducto: 1, cantidadPedida: 10, cantidadSugerida: 8 },
    { idProducto: 3, cantidadPedida: 12, cantidadSugerida: 12 },
  ],
};
const TODO_RECIBIDO = [
  { idProducto: 1, cantidadRecibida: 10 },
  { idProducto: 3, cantidadRecibida: 12 },
];

const autorizado = (peticion, token = encargado) =>
  peticion.set('Authorization', `Bearer ${token}`);
const crear = (cuerpo, token) =>
  autorizado(request(app).post('/api/pedidos-compra'), token).send(cuerpo);
const listar = (query = '', token) =>
  autorizado(request(app).get(`/api/pedidos-compra${query}`), token);
const recibir = (id, detalles, token) =>
  autorizado(request(app).post(`/api/pedidos-compra/${id}/recibir`), token).send({ detalles });
const cancelar = (id, token) =>
  autorizado(request(app).post(`/api/pedidos-compra/${id}/cancelar`), token);

/** Lo que la sugerencia de compra considera en camino para el producto. */
async function enCaminoDe(sku) {
  const res = await autorizado(request(app).get('/api/reposicion/sugerencias'));
  return res.body.datos.proveedores.flatMap((g) => g.productos).find((p) => p.sku === sku).enCamino;
}

const contar = async (sql, params = []) => (await pool.query(sql, params)).rows[0].total;

describe('CP-PED — Pedidos de compra', () => {
  test('CP-PED-01 (PC1, PC2): se exige sesión; ambos roles operan y un rol fuera de la lista no', async () => {
    const otroRol = jwt.sign(
      { sub: 1, nombre: 'Rol desconocido', email: 'otro@comercio.cl', rol: 'INVITADO' },
      env.jwt.secret,
      { expiresIn: '5m' }
    );

    const sinToken = await request(app).get('/api/pedidos-compra');
    const delAdmin = await crear(PEDIDO, admin);
    const delEncargado = await listar('', encargado);
    const id = delAdmin.body.datos.id_pedido;
    const denegados = await Promise.all([
      listar('', otroRol),
      crear(PEDIDO, otroRol),
      recibir(id, TODO_RECIBIDO, otroRol),
      cancelar(id, otroRol),
    ]);

    expect(sinToken.status).toBe(401);
    expect(delAdmin.status).toBe(201);
    expect(delEncargado.status).toBe(200);
    expect(delEncargado.body.total).toBe(1);
    denegados.forEach((res) => {
      expect(res.status).toBe(403);
      expect(res.body.error.codigo).toBe('PC2_ROL_INSUFICIENTE');
    });
  });

  test('CP-PED-02: el alta crea un pedido pendiente con la cantidad sugerida y la pedida', async () => {
    const res = await crear(PEDIDO);

    expect(res.status).toBe(201);
    expect(res.body.datos).toMatchObject({
      estado: 'PENDIENTE',
      id_proveedor: 2,
      proveedor: 'Comercial El Maestro SpA',
      usuario: 'Encargado de inventario',
      observacion: 'Pedido quincenal',
      recibido_en: null,
      total_pedido: 22,
      total_recibido: null,
    });
    expect(res.body.datos.detalles).toEqual([
      expect.objectContaining({
        sku: 'FER-001',
        cantidad_sugerida: 8,
        cantidad_pedida: 10,
        cantidad_recibida: null,
      }),
      expect.objectContaining({
        sku: 'FER-003',
        cantidad_sugerida: 12,
        cantidad_pedida: 12,
        cantidad_recibida: null,
      }),
    ]);
    // Mientras está pendiente cuenta como en camino; crearlo no mueve el stock.
    expect(await enCaminoDe('FER-001')).toBe(10);
    expect(await stockDe(1)).toBe(24);
  });

  test('CP-PED-03 (PC3): un pedido sin productos, con cantidad 0 o con productos repetidos es rechazado', async () => {
    const casos = [
      [{ idProveedor: 2, detalles: [] }, 'detalles'],
      [{ idProveedor: 2, detalles: [{ idProducto: 1, cantidadPedida: 0 }] }, 'detalles.0.cantidadPedida'],
      [
        {
          idProveedor: 2,
          detalles: [
            { idProducto: 1, cantidadPedida: 2 },
            { idProducto: 1, cantidadPedida: 3 },
          ],
        },
        'detalles',
      ],
      [{ detalles: PEDIDO.detalles }, 'idProveedor'],
    ];

    for (const [cuerpo, campo] of casos) {
      const res = await crear(cuerpo);
      expect(res.status).toBe(422);
      expect(res.body.error.detalles[0].campo).toBe(campo);
    }
    expect(await contar('SELECT COUNT(*)::int AS total FROM pedido_compra')).toBe(0);
  });

  test('CP-PED-04: un proveedor o producto inexistente, o un producto dado de baja, no generan pedido', async () => {
    await autorizado(request(app).delete('/api/productos/2'), admin);

    const sinProveedor = await crear({ ...PEDIDO, idProveedor: 999 });
    const sinProducto = await crear({ ...PEDIDO, detalles: [{ idProducto: 999, cantidadPedida: 5 }] });
    const conBaja = await crear({
      ...PEDIDO,
      detalles: [...PEDIDO.detalles, { idProducto: 2, cantidadPedida: 6 }],
    });

    expect(sinProveedor.status).toBe(404);
    expect(sinProveedor.body.error.codigo).toBe('PROVEEDOR_NO_ENCONTRADO');
    expect(sinProducto.status).toBe(404);
    expect(sinProducto.body.error.codigo).toBe('PRODUCTO_NO_ENCONTRADO');
    expect(conBaja.status).toBe(409);
    expect(conBaja.body.error).toMatchObject({ codigo: 'PRODUCTO_INACTIVO' });
    expect(conBaja.body.error.mensaje).toContain('FER-002');
    expect(await contar('SELECT COUNT(*)::int AS total FROM pedido_compra')).toBe(0);
  });

  test('CP-PED-05: el listado muestra los pendientes y filtra por estado, en mayúsculas o minúsculas', async () => {
    const primero = await crear(PEDIDO);
    await crear({ idProveedor: 1, detalles: [{ idProducto: 9, cantidadPedida: 12 }] });
    await cancelar(primero.body.datos.id_pedido);

    const pendientes = await listar();
    const cancelados = await listar('?estado=cancelado');
    const todos = await listar('?estado=TODOS');
    const invalido = await listar('?estado=perdido');

    expect(pendientes.body.datos.map((p) => p.estado)).toEqual(['PENDIENTE']);
    expect(pendientes.body.datos[0].detalles[0]).toMatchObject({ sku: 'BEB-001', unidad_compra: 6 });
    expect(cancelados.body.total).toBe(1);
    expect(todos.body.total).toBe(2);
    expect(invalido.status).toBe(422);
    expect(invalido.body.error.detalles[0].campo).toBe('estado');
  });

  test('CP-PED-06: recibir registra una entrada por producto, sube el stock y cierra el pedido', async () => {
    const { body } = await crear(PEDIDO);
    const id = body.datos.id_pedido;

    const res = await recibir(id, TODO_RECIBIDO);

    expect(res.status).toBe(200);
    expect(res.body.datos.pedido).toMatchObject({ estado: 'RECIBIDO', total_recibido: 22 });
    expect(res.body.datos.pedido.recibido_en).not.toBeNull();
    expect(
      res.body.datos.entradas.map((e) => [e.producto.sku, e.stockAnterior, e.stockResultante])
    ).toEqual([
      ['FER-001', 24, 34],
      ['FER-003', 8, 20],
    ]);
    expect(await stockDe(1)).toBe(34);
    expect(await stockDe(3)).toBe(20);

    // Las entradas se registran con el servicio de movimientos y quedan ligadas al pedido.
    const { rows } = await pool.query(
      `SELECT m.tipo, m.motivo, m.cantidad, m.id_proveedor, m.observacion, u.email
         FROM movimiento m
         JOIN usuario u ON u.id_usuario = m.id_usuario
        WHERE m.id_pedido = $1
        ORDER BY m.id_producto`,
      [id]
    );
    const entrada = {
      tipo: 'ENTRADA',
      motivo: 'COMPRA',
      id_proveedor: 2,
      observacion: `Recepción del pedido #${id}`,
      email: 'encargado@comercio.cl',
    };
    expect(rows).toEqual([
      { ...entrada, cantidad: 10 },
      { ...entrada, cantidad: 12 },
    ]);
    // Lo recibido deja de estar en camino.
    expect(await enCaminoDe('FER-001')).toBe(0);
  });

  test('CP-PED-07 (PC5): la recepción cierra la alerta activa del producto repuesto', async () => {
    // FER-003 tiene 8 y mínimo 15: una venta abre la alerta.
    await autorizado(request(app).post('/api/movimientos')).send({
      idProducto: 3,
      tipo: 'SALIDA',
      cantidad: 1,
      motivo: 'VENTA',
    });
    const { body } = await crear(PEDIDO);

    const res = await recibir(body.datos.id_pedido, TODO_RECIBIDO);

    const { rows } = await pool.query('SELECT estado, resuelta_en FROM alerta WHERE id_producto = 3');
    expect(res.status).toBe(200);
    expect(rows).toHaveLength(1);
    expect(rows[0].estado).toBe('RESUELTA');
    expect(rows[0].resuelta_en).not.toBeNull();
  });

  test('CP-PED-08 (PC6): si una entrada falla, la recepción completa se revierte', async () => {
    const { body } = await crear(PEDIDO);
    const id = body.datos.id_pedido;
    // FER-003 queda inactivo después de pedirlo: su entrada será rechazada. La API
    // ya no permite esa baja (CP-PROD-21), así que el estado se fuerza en la base.
    await pool.query('UPDATE producto SET activo = FALSE WHERE id_producto = 3');

    const res = await recibir(id, TODO_RECIBIDO);

    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PRODUCTO_INACTIVO');
    expect(res.body.error.mensaje).toContain('FER-003');
    // La entrada de FER-001, registrada antes en la misma transacción, también se revirtió.
    expect(await stockDe(1)).toBe(24);
    expect(await contar('SELECT COUNT(*)::int AS total FROM movimiento WHERE id_pedido = $1', [id])).toBe(0);
    const pedido = await pool.query(
      'SELECT estado, recibido_en FROM pedido_compra WHERE id_pedido = $1',
      [id]
    );
    expect(pedido.rows[0]).toEqual({ estado: 'PENDIENTE', recibido_en: null });
  });

  test('CP-PED-09: se puede recibir menos de lo pedido o nada de un producto', async () => {
    const { body } = await crear(PEDIDO);

    const res = await recibir(body.datos.id_pedido, [
      { idProducto: 1, cantidadRecibida: 0 },
      { idProducto: 3, cantidadRecibida: 7 },
    ]);

    expect(res.status).toBe(200);
    expect(res.body.datos.entradas).toHaveLength(1);
    expect(res.body.datos.pedido).toMatchObject({
      estado: 'RECIBIDO',
      total_pedido: 22,
      total_recibido: 7,
    });
    expect(
      res.body.datos.pedido.detalles.map((d) => [d.sku, d.cantidad_pedida, d.cantidad_recibida])
    ).toEqual([
      ['FER-001', 10, 0],
      ['FER-003', 12, 7],
    ]);
    expect(await stockDe(1)).toBe(24);
    expect(await stockDe(3)).toBe(15);
  });

  test('CP-PED-10 (PC3): la recepción exige cantidades válidas para todos los productos del pedido', async () => {
    const { body } = await crear(PEDIDO);
    const id = body.datos.id_pedido;

    const incompleta = await recibir(id, [{ idProducto: 1, cantidadRecibida: 10 }]);
    const conAjeno = await recibir(id, [...TODO_RECIBIDO, { idProducto: 5, cantidadRecibida: 1 }]);
    const enCero = await recibir(id, [
      { idProducto: 1, cantidadRecibida: 0 },
      { idProducto: 3, cantidadRecibida: 0 },
    ]);
    const negativa = await recibir(id, [
      { idProducto: 1, cantidadRecibida: -2 },
      { idProducto: 3, cantidadRecibida: 12 },
    ]);

    expect(incompleta.status).toBe(422);
    expect(incompleta.body.error).toMatchObject({
      codigo: 'PEDIDO_DETALLE_INVALIDO',
      detalles: { faltantes: [3], ajenos: [] },
    });
    expect(conAjeno.body.error).toMatchObject({
      codigo: 'PEDIDO_DETALLE_INVALIDO',
      detalles: { faltantes: [], ajenos: [5] },
    });
    expect(enCero.status).toBe(422);
    expect(enCero.body.error.codigo).toBe('PEDIDO_SIN_RECEPCION');
    expect(negativa.status).toBe(422);
    expect(negativa.body.error.detalles[0].campo).toBe('detalles.0.cantidadRecibida');

    // Ningún intento tocó el pedido ni el stock.
    const pedido = await pool.query('SELECT estado FROM pedido_compra WHERE id_pedido = $1', [id]);
    expect(pedido.rows[0].estado).toBe('PENDIENTE');
    expect(await stockDe(1)).toBe(24);
  });

  test('CP-PED-11: un pedido recibido o cancelado no se vuelve a recibir ni a cancelar', async () => {
    const recibido = (await crear(PEDIDO)).body.datos.id_pedido;
    const cancelado = (await crear(PEDIDO)).body.datos.id_pedido;
    await recibir(recibido, TODO_RECIBIDO);
    await cancelar(cancelado);

    const intentos = await Promise.all([
      recibir(recibido, TODO_RECIBIDO),
      cancelar(recibido),
      recibir(cancelado, TODO_RECIBIDO),
      cancelar(cancelado),
    ]);
    const inexistentes = await Promise.all([recibir(999, TODO_RECIBIDO), cancelar(999)]);

    intentos.forEach((res) => {
      expect(res.status).toBe(409);
      expect(res.body.error.codigo).toBe('PEDIDO_NO_PENDIENTE');
    });
    expect(intentos[0].body.error.mensaje).toBe(
      `El pedido #${recibido} ya fue recibido: solo se pueden recibir pedidos pendientes.`
    );
    expect(intentos[3].body.error.mensaje).toBe(
      `El pedido #${cancelado} ya fue cancelado: solo se pueden cancelar pedidos pendientes.`
    );
    inexistentes.forEach((res) => {
      expect(res.status).toBe(404);
      expect(res.body.error.codigo).toBe('PEDIDO_NO_ENCONTRADO');
    });
    // El stock subió una sola vez.
    expect(await stockDe(1)).toBe(34);
  });

  test('CP-PED-12: cancelar deja el pedido CANCELADO sin tocar el stock y ya no cuenta como en camino', async () => {
    const { body } = await crear(PEDIDO);
    expect(await enCaminoDe('FER-001')).toBe(10);

    const res = await cancelar(body.datos.id_pedido);

    expect(res.status).toBe(200);
    expect(res.body.datos).toMatchObject({ estado: 'CANCELADO', recibido_en: null });
    expect(await enCaminoDe('FER-001')).toBe(0);
    expect(await stockDe(1)).toBe(24);
  });

  test('CP-PED-13: el alta, la recepción y la cancelación quedan en la bitácora', async () => {
    const recibido = (await crear(PEDIDO)).body.datos.id_pedido;
    const cancelado = (
      await crear({ idProveedor: 1, detalles: [{ idProducto: 9, cantidadPedida: 12 }] }, admin)
    ).body.datos.id_pedido;
    await recibir(recibido, [
      { idProducto: 1, cantidadRecibida: 10 },
      { idProducto: 3, cantidadRecibida: 10 },
    ]);
    await cancelar(cancelado, admin);

    const { rows } = await pool.query(
      `SELECT a.evento, a.resultado, a.detalle, u.email
         FROM auditoria a
         JOIN usuario u ON u.id_usuario = a.id_usuario
        WHERE a.evento LIKE 'PEDIDO\\_%'
        ORDER BY a.id_auditoria`
    );

    expect(rows).toEqual([
      {
        evento: 'PEDIDO_ALTA',
        resultado: 'EXITOSO',
        detalle: `Pedido #${recibido} a Comercial El Maestro SpA: 2 productos, 22 unidades`,
        email: 'encargado@comercio.cl',
      },
      {
        evento: 'PEDIDO_ALTA',
        resultado: 'EXITOSO',
        detalle: `Pedido #${cancelado} a Distribuidora Santiago Ltda.: 1 producto, 12 unidades`,
        email: 'admin@comercio.cl',
      },
      {
        evento: 'PEDIDO_RECEPCION',
        resultado: 'EXITOSO',
        detalle: `Pedido #${recibido} de Comercial El Maestro SpA: recibidas 20 de 22 unidades (2 ingresos)`,
        email: 'encargado@comercio.cl',
      },
      {
        evento: 'PEDIDO_CANCELACION',
        resultado: 'EXITOSO',
        detalle: `Pedido #${cancelado} a Distribuidora Santiago Ltda.: cancelado con 12 unidades pendientes`,
        email: 'admin@comercio.cl',
      },
    ]);
  });

  test('CP-PED-14 (PC6): cinco recepciones simultáneas del mismo pedido lo registran una sola vez', async () => {
    // Seis productos (24, 40, 8, 60, 120 y 12 en stock), 5 unidades de cada uno.
    const productos = [1, 2, 3, 4, 5, 6];
    const { body } = await crear({
      idProveedor: 2,
      detalles: productos.map((idProducto) => ({ idProducto, cantidadPedida: 5 })),
    });
    const id = body.datos.id_pedido;
    const lineas = productos.map((idProducto) => ({ idProducto, cantidadRecibida: 5 }));

    // Se abren las conexiones antes: si cada recepción tuviera que abrir la suya,
    // la primera terminaría antes de que empezaran las demás y no habría carrera.
    await Promise.all(productos.map(() => pool.query('SELECT pg_sleep(0.05)')));

    const resultados = await Promise.all(productos.slice(0, 5).map(() => recibir(id, lineas)));

    // El bloqueo del pedido deja pasar una recepción; las demás lo encuentran recibido.
    expect(resultados.map((res) => res.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect(await contar('SELECT COUNT(*)::int AS total FROM movimiento WHERE id_pedido = $1', [id])).toBe(6);
    expect(await stockDe(1)).toBe(29);
    expect(await stockDe(6)).toBe(17);
  });
});

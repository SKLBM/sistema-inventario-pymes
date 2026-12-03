'use strict';

/**
 * Casos de prueba del módulo de catálogo de productos.
 * Verifican los puntos de control PC2 (autorización por rol) y PC3 (validación
 * de datos de entrada).
 */

const {
  app,
  pool,
  request,
  reiniciarBaseDatos,
  tokenAdmin,
  tokenEncargado,
} = require('./helpers');

let admin;
let encargado;

beforeAll(async () => {
  await reiniciarBaseDatos();
  admin = await tokenAdmin();
  encargado = await tokenEncargado();
});

afterAll(() => pool.end());

describe('CP-PROD — Módulo de catálogo de productos', () => {
  test('CP-PROD-01: el catálogo se lista con los datos sembrados', async () => {
    const res = await request(app).get('/api/productos').set('Authorization', `Bearer ${encargado}`);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(12);
    expect(res.body.datos[0]).toHaveProperty('sku');
    expect(res.body.datos[0]).toHaveProperty('en_alerta');
  });

  test('CP-PROD-02: la búsqueda filtra por nombre o SKU', async () => {
    const res = await request(app)
      .get('/api/productos?buscar=FER')
      .set('Authorization', `Bearer ${encargado}`);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    res.body.datos.forEach((p) => expect(p.sku).toMatch(/^FER-/));
  });

  test('CP-PROD-03: el alta de un producto devuelve 201 y su identificador', async () => {
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${encargado}`)
      .send({
        sku: 'TEST-100',
        nombre: 'Producto de prueba',
        idCategoria: 1,
        precioCosto: 1500,
        stockActual: 10,
        stockMinimo: 3,
      });

    expect(res.status).toBe(201);
    expect(res.body.datos.sku).toBe('TEST-100');
    expect(res.body.datos.stock_actual).toBe(10);
  });

  test('CP-PROD-04: un SKU duplicado es rechazado con 409', async () => {
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ sku: 'TEST-100', nombre: 'Otro producto' });

    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('SKU_DUPLICADO');
  });

  test('CP-PROD-05 (PC3): un stock mínimo negativo es rechazado con 422', async () => {
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ sku: 'TEST-101', nombre: 'Producto inválido', stockMinimo: -5 });

    expect(res.status).toBe(422);
    expect(res.body.error.codigo).toBe('PC3_VALIDACION');
    expect(res.body.error.detalles[0].campo).toBe('stockMinimo');
  });

  test('CP-PROD-06 (PC3): faltando el nombre, la solicitud no llega a la base de datos', async () => {
    const antes = await pool.query('SELECT COUNT(*)::int AS total FROM producto');
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ sku: 'TEST-102' });
    const despues = await pool.query('SELECT COUNT(*)::int AS total FROM producto');

    expect(res.status).toBe(422);
    expect(despues.rows[0].total).toBe(antes.rows[0].total);
  });

  test('CP-PROD-07 (PC2): el encargado no puede eliminar productos', async () => {
    const res = await request(app)
      .delete('/api/productos/1')
      .set('Authorization', `Bearer ${encargado}`);

    expect(res.status).toBe(403);
    expect(res.body.error.codigo).toBe('PC2_ROL_INSUFICIENTE');
  });

  test('CP-PROD-08 (PC2): el administrador sí puede dar de baja un producto', async () => {
    const res = await request(app)
      .delete('/api/productos/12')
      .set('Authorization', `Bearer ${admin}`);

    expect(res.status).toBe(200);
    expect(res.body.datos.desactivado).toBe(true);
  });

  test('CP-PROD-09 (PC2): el intento denegado queda registrado en la bitácora', async () => {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS total FROM auditoria
        WHERE evento = 'AUTORIZACION' AND resultado = 'DENEGADO'`
    );
    expect(rows[0].total).toBeGreaterThanOrEqual(1);
  });

  test('CP-PROD-10: un producto inexistente devuelve 404', async () => {
    const res = await request(app)
      .get('/api/productos/9999')
      .set('Authorization', `Bearer ${encargado}`);

    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('PRODUCTO_NO_ENCONTRADO');
  });

  test('CP-PROD-11: el resumen del dashboard entrega los indicadores esperados', async () => {
    const res = await request(app)
      .get('/api/productos/resumen')
      .set('Authorization', `Bearer ${encargado}`);

    expect(res.status).toBe(200);
    expect(res.body.datos).toHaveProperty('total_productos');
    expect(res.body.datos).toHaveProperty('productos_criticos');
    expect(res.body.datos).toHaveProperty('alertas_activas');
  });

  test('CP-PROD-12: editar solo el mínimo conserva el precio de costo y los demás datos', async () => {
    // Producto 4: Ampolleta LED, costo 1290 y mínimo 20.
    const antes = await request(app).get('/api/productos/4').set('Authorization', `Bearer ${encargado}`);

    const res = await request(app)
      .put('/api/productos/4')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ stockMinimo: 25 });

    expect(res.status).toBe(200);
    expect(res.body.datos.stock_minimo).toBe(25);
    expect(res.body.datos.precio_costo).toBe(antes.body.datos.precio_costo);
    expect(res.body.datos.nombre).toBe(antes.body.datos.nombre);
    expect(res.body.datos.id_categoria).toBe(antes.body.datos.id_categoria);
  });

  test('CP-PROD-13: enviar la categoría en null deja el producto sin categoría', async () => {
    const res = await request(app)
      .put('/api/productos/5')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ idCategoria: null });

    expect(res.status).toBe(200);
    expect(res.body.datos.id_categoria).toBeNull();
    expect(res.body.datos.categoria).toBeNull();
  });

  test('CP-PROD-14: el alta guarda el proveedor habitual, la unidad de compra y la vida útil', async () => {
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${encargado}`)
      .send({
        sku: 'TEST-200',
        nombre: 'Yogur natural 1 kg',
        idCategoria: 5,
        idProveedor: 1,
        precioCosto: 1800,
        unidadCompra: 6,
        vidaUtilDias: 15,
      });

    expect(res.status).toBe(201);
    expect(res.body.datos).toMatchObject({
      id_proveedor: 1,
      proveedor: 'Distribuidora Santiago Ltda.',
      unidad_compra: 6,
      vida_util_dias: 15,
    });
  });

  test('CP-PROD-15: sin datos de compra, el producto se compra por unidad y no es perecible', async () => {
    const res = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ sku: 'TEST-201', nombre: 'Producto sin datos de compra' });

    expect(res.status).toBe(201);
    expect(res.body.datos).toMatchObject({ id_proveedor: null, unidad_compra: 1, vida_util_dias: null });
  });

  test('CP-PROD-16 (PC3): una unidad de compra o una vida útil no positivas son rechazadas', async () => {
    const unidad = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ sku: 'TEST-202', nombre: 'Pack inválido', unidadCompra: 0 });
    const vidaUtil = await request(app)
      .put('/api/productos/1')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ vidaUtilDias: -3 });

    expect(unidad.status).toBe(422);
    expect(unidad.body.error.detalles[0].campo).toBe('unidadCompra');
    expect(vidaUtil.status).toBe(422);
    expect(vidaUtil.body.error.detalles[0].campo).toBe('vidaUtilDias');
  });

  test('CP-PROD-17: un proveedor habitual inexistente es rechazado con 404', async () => {
    const alta = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ sku: 'TEST-203', nombre: 'Producto huérfano', idProveedor: 999 });
    const edicion = await request(app)
      .put('/api/productos/1')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ idProveedor: 999 });

    [alta, edicion].forEach((res) => {
      expect(res.status).toBe(404);
      expect(res.body.error.codigo).toBe('PROVEEDOR_NO_ENCONTRADO');
    });
  });

  test('CP-PROD-18: la edición quita el proveedor y la vida útil con null y conserva el pack', async () => {
    const alta = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ sku: 'TEST-204', nombre: 'Leche entera 1 L', idProveedor: 1, unidadCompra: 12, vidaUtilDias: 10 });

    const res = await request(app)
      .put(`/api/productos/${alta.body.datos.id_producto}`)
      .set('Authorization', `Bearer ${encargado}`)
      .send({ idProveedor: null, vidaUtilDias: null });

    expect(res.status).toBe(200);
    expect(res.body.datos).toMatchObject({ id_proveedor: null, vida_util_dias: null, unidad_compra: 12 });
  });

  test('CP-PROD-19: la edición queda en la bitácora con el detalle del cambio', async () => {
    // Producto 7: Cloro gel, mínimo 12. Es la misma operación que "Aplicar" el mínimo sugerido.
    const res = await request(app)
      .put('/api/productos/7')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ stockMinimo: 15 });

    const { rows } = await pool.query(
      `SELECT a.detalle, a.resultado, u.email
         FROM auditoria a
         LEFT JOIN usuario u ON u.id_usuario = a.id_usuario
        WHERE a.evento = 'PRODUCTO_MODIFICACION'
        ORDER BY a.id_auditoria DESC
        LIMIT 1`
    );

    expect(res.status).toBe(200);
    expect(rows[0]).toEqual({
      detalle: 'ASE-001: stock mínimo 12 → 15',
      resultado: 'EXITOSO',
      email: 'encargado@comercio.cl',
    });
  });

  test('CP-PROD-20: la baja queda en la bitácora con el producto y el administrador', async () => {
    const { rows: productos } = await pool.query('SELECT sku, nombre FROM producto WHERE id_producto = 10');
    const res = await request(app).delete('/api/productos/10').set('Authorization', `Bearer ${admin}`);

    const { rows } = await pool.query(
      `SELECT a.detalle, a.resultado, u.email
         FROM auditoria a
         LEFT JOIN usuario u ON u.id_usuario = a.id_usuario
        WHERE a.evento = 'PRODUCTO_BAJA'
        ORDER BY a.id_auditoria DESC
        LIMIT 1`
    );

    expect(res.status).toBe(200);
    expect(rows[0]).toEqual({
      detalle: `Dio de baja el producto ${productos[0].sku} (${productos[0].nombre})`,
      resultado: 'EXITOSO',
      email: 'admin@comercio.cl',
    });
  });

  test('CP-PROD-21: no se da de baja un producto que está en un pedido pendiente', async () => {
    const pedido = await request(app)
      .post('/api/pedidos-compra')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ idProveedor: 2, detalles: [{ idProducto: 1, cantidadPedida: 10 }] });
    const idPedido = pedido.body.datos.id_pedido;
    const darDeBaja = () =>
      request(app).delete('/api/productos/1').set('Authorization', `Bearer ${admin}`);

    const rechazada = await darDeBaja();

    expect(rechazada.status).toBe(409);
    expect(rechazada.body.error.codigo).toBe('PRODUCTO_EN_PEDIDO_PENDIENTE');
    expect(rechazada.body.error.mensaje).toContain(`#${idPedido}`);
    const { rows } = await pool.query('SELECT activo FROM producto WHERE id_producto = 1');
    expect(rows[0].activo).toBe(true);

    // Con el pedido cancelado, la baja procede.
    await request(app)
      .post(`/api/pedidos-compra/${idPedido}/cancelar`)
      .set('Authorization', `Bearer ${encargado}`);
    expect((await darDeBaja()).status).toBe(200);
  });
});

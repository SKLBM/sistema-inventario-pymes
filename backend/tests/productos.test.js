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
});

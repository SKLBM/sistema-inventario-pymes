'use strict';

/**
 * Casos de prueba de los módulos de alertas, reportes, catálogo auxiliar y
 * gestión de usuarios. Completan la cobertura de la capa de lógica de negocio
 * comprometida en el plan de calidad (sección 8.8 del portafolio).
 */

const {
  app,
  pool,
  request,
  PASSWORD,
  reiniciarBaseDatos,
  obtenerToken,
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

const conEncargado = (metodo, ruta) =>
  request(app)[metodo](ruta).set('Authorization', `Bearer ${encargado}`);
const conAdmin = (metodo, ruta) => request(app)[metodo](ruta).set('Authorization', `Bearer ${admin}`);

describe('CP-ALE — Módulo de alertas', () => {
  test('CP-ALE-01: los productos críticos del seed se listan correctamente', async () => {
    // FER-003 (8/15), ELE-003 (12/15) y ABA-002 (9/10) nacen bajo su mínimo.
    const res = await conEncargado('get', '/api/alertas/criticos');

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    res.body.datos.forEach((p) => expect(p.stock_actual).toBeLessThanOrEqual(p.stock_minimo));
  });

  test('CP-ALE-02: una alerta generada por un movimiento aparece en el listado', async () => {
    await conEncargado('post', '/api/movimientos').send({
      idProducto: 1,
      tipo: 'SALIDA',
      cantidad: 20,
      motivo: 'VENTA',
    });

    const res = await conEncargado('get', '/api/alertas');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.datos[0]).toMatchObject({ sku: 'FER-001', estado: 'ACTIVA' });
  });

  // Las alertas no se cierran a mano: siguen al stock y al mínimo del producto.
  const alertasDe = async (idProducto) =>
    (
      await pool.query(
        `SELECT id_alerta, estado, id_movimiento, stock_resultante, stock_minimo,
                generada_en, resuelta_en
           FROM alerta WHERE id_producto = $1 ORDER BY id_alerta`,
        [idProducto]
      )
    ).rows;
  const activasDe = async (idProducto) =>
    (await alertasDe(idProducto)).filter((a) => a.estado === 'ACTIVA');

  test('CP-ALE-03 (PC5): bajar el mínimo por debajo del stock resuelve la alerta', async () => {
    // Tras CP-ALE-02, FER-001 tiene 4 unidades y mínimo 5.
    const res = await conEncargado('put', '/api/productos/1').send({ stockMinimo: 3 });

    const alertas = await alertasDe(1);
    expect(res.status).toBe(200);
    expect(alertas).toHaveLength(1);
    expect(alertas[0].estado).toBe('RESUELTA');
    expect(alertas[0].resuelta_en).not.toBeNull();
    expect((await conEncargado('get', '/api/alertas')).body.total).toBe(0);
  });

  test('CP-ALE-04 (PC5): subir el mínimo hasta el stock abre una alerta sin movimiento', async () => {
    const res = await conEncargado('put', '/api/productos/1').send({ stockMinimo: 4 });

    const activas = await activasDe(1);
    expect(res.status).toBe(200);
    expect(activas).toHaveLength(1);
    expect(activas[0]).toMatchObject({ id_movimiento: null, stock_resultante: 4, stock_minimo: 4 });
  });

  test('CP-ALE-05 (PC5): con la alerta abierta, un mínimo nuevo la actualiza sin duplicarla', async () => {
    const [antes] = await activasDe(1);

    await conEncargado('put', '/api/productos/1').send({ stockMinimo: 10 });

    const activas = await activasDe(1);
    const listado = await conEncargado('get', '/api/alertas');
    expect(activas).toHaveLength(1);
    expect(activas[0]).toMatchObject({
      id_alerta: antes.id_alerta,
      stock_minimo: 10,
      generada_en: antes.generada_en,
    });
    expect(listado.body.datos[0]).toMatchObject({ sku: 'FER-001', stock_minimo: 10 });
  });

  test('CP-ALE-06 (PC5): dar de baja un producto resuelve su alerta activa', async () => {
    const res = await conAdmin('delete', '/api/productos/1');

    expect(res.status).toBe(200);
    expect(await activasDe(1)).toHaveLength(0);
    expect((await conEncargado('get', '/api/alertas')).body.total).toBe(0);
  });
});

describe('CP-REP — Módulo de reportes', () => {
  test('CP-REP-01: el reporte de movimientos entrega detalle y totales', async () => {
    const res = await conEncargado('get', '/api/reportes/movimientos');

    expect(res.status).toBe(200);
    expect(res.body.datos.totalRegistros).toBeGreaterThanOrEqual(1);
    expect(res.body.datos.totales).toHaveProperty('unidadesRetiradas');
    expect(res.body.datos.movimientos[0]).toHaveProperty('valor_movimiento');
  });

  test('CP-REP-02: el filtro por tipo acota los resultados', async () => {
    await conEncargado('post', '/api/movimientos').send({
      idProducto: 2,
      tipo: 'ENTRADA',
      cantidad: 5,
      motivo: 'COMPRA',
      idProveedor: 1,
    });

    const res = await conEncargado('get', '/api/reportes/movimientos?tipo=ENTRADA');

    expect(res.status).toBe(200);
    res.body.datos.movimientos.forEach((m) => expect(m.tipo).toBe('ENTRADA'));
  });

  test('CP-REP-03 (PC3): un formato de fecha inválido es rechazado con 422', async () => {
    const res = await conEncargado('get', '/api/reportes/movimientos?desde=17-09-2026');

    expect(res.status).toBe(422);
    expect(res.body.error.codigo).toBe('PC3_VALIDACION');
  });

  test('CP-REP-04: un período sin movimientos devuelve el reporte vacío', async () => {
    const res = await conEncargado('get', '/api/reportes/movimientos?desde=2020-01-01&hasta=2020-01-31');

    expect(res.status).toBe(200);
    expect(res.body.datos.totalRegistros).toBe(0);
  });

  test('CP-REP-05: el inventario valorizado agrupa por categoría', async () => {
    const res = await conEncargado('get', '/api/reportes/inventario');

    expect(res.status).toBe(200);
    expect(res.body.datos.length).toBeGreaterThanOrEqual(5);
    expect(res.body.datos[0]).toHaveProperty('valorizado');
    expect(res.body.datos[0]).toHaveProperty('criticos');
  });

  test('CP-REP-06: la serie diaria devuelve un punto por día solicitado', async () => {
    const res = await conEncargado('get', '/api/reportes/serie?dias=7');

    expect(res.status).toBe(200);
    expect(res.body.datos).toHaveLength(7);
    expect(res.body.datos[0]).toHaveProperty('entradas');
    expect(res.body.datos[0]).toHaveProperty('salidas');
  });
});

describe('CP-CAT — Categorías y proveedores', () => {
  test('CP-CAT-01: las categorías incluyen el conteo de productos', async () => {
    const res = await conEncargado('get', '/api/categorias');

    expect(res.status).toBe(200);
    expect(res.body.datos).toHaveLength(5);
    expect(res.body.datos[0]).toHaveProperty('total_productos');
  });

  test('CP-CAT-02 (PC2): el encargado no puede crear categorías', async () => {
    const res = await conEncargado('post', '/api/categorias').send({ nombre: 'Jardinería' });

    expect(res.status).toBe(403);
    expect(res.body.error.codigo).toBe('PC2_ROL_INSUFICIENTE');
  });

  test('CP-CAT-03: el administrador sí puede crear categorías', async () => {
    const res = await conAdmin('post', '/api/categorias').send({
      nombre: 'Jardinería',
      descripcion: 'Herramientas y productos de jardín',
    });

    expect(res.status).toBe(201);
    expect(res.body.datos.nombre).toBe('Jardinería');
  });

  test('CP-CAT-04: los proveedores se listan y se pueden crear', async () => {
    const creacion = await conEncargado('post', '/api/proveedores').send({
      nombre: 'Comercial Nueva Ltda.',
      contacto: 'Ana Pérez',
      telefono: '+56 9 1111 2222',
    });
    const listado = await conEncargado('get', '/api/proveedores');

    expect(creacion.status).toBe(201);
    expect(listado.body.datos).toHaveLength(4);
  });

  test('CP-CAT-05: los proveedores se listan con su frecuencia de pedido y días de entrega', async () => {
    const res = await conEncargado('get', '/api/proveedores');
    const porNombre = Object.fromEntries(res.body.datos.map((p) => [p.nombre, p]));

    expect(res.status).toBe(200);
    expect(porNombre['Distribuidora Santiago Ltda.']).toMatchObject({
      frecuencia_pedido_dias: 7,
      dias_entrega: 2,
    });
    expect(porNombre['Comercial El Maestro SpA']).toMatchObject({
      frecuencia_pedido_dias: 14,
      dias_entrega: 3,
    });
  });

  test('CP-CAT-06: un proveedor creado sin R ni L pide cada 7 días y entrega en 1', async () => {
    const res = await conEncargado('post', '/api/proveedores').send({ nombre: 'Distribuidora Sur' });

    expect(res.status).toBe(201);
    expect(res.body.datos).toMatchObject({ frecuencia_pedido_dias: 7, dias_entrega: 1 });
  });

  test('CP-CAT-07: la edición de R y L se guarda y queda en la bitácora', async () => {
    // L = 0 es válido: corresponde a comprar en un mayorista. El contacto admite
    // NULL, así que enviarlo en null lo deja vacío.
    const res = await conEncargado('put', '/api/proveedores/1').send({
      frecuenciaPedidoDias: 10,
      diasEntrega: 0,
      contacto: null,
    });

    const { rows } = await pool.query(
      `SELECT detalle FROM auditoria
        WHERE evento = 'PROVEEDOR_MODIFICACION' AND resultado = 'EXITOSO'
        ORDER BY id_auditoria DESC LIMIT 1`
    );

    expect(res.status).toBe(200);
    expect(res.body.datos).toMatchObject({
      frecuencia_pedido_dias: 10,
      dias_entrega: 0,
      contacto: null,
      telefono: '+56 2 2345 6789',
    });
    expect(rows[0].detalle).toBe(
      'Distribuidora Santiago Ltda.: contacto Carolina Rojas → —; ' +
        'frecuencia de pedido (días) 7 → 10; días de entrega 2 → 0'
    );
  });

  test('CP-CAT-08 (PC3): una frecuencia menor a 1 día o días de entrega negativos son rechazados', async () => {
    const res = await conEncargado('put', '/api/proveedores/2').send({
      frecuenciaPedidoDias: 0,
      diasEntrega: -1,
    });

    expect(res.status).toBe(422);
    expect(res.body.error.detalles.map((d) => d.campo)).toEqual(['frecuenciaPedidoDias', 'diasEntrega']);
  });

  test('CP-CAT-09: la edición de un proveedor inexistente devuelve 404', async () => {
    const res = await conEncargado('put', '/api/proveedores/999').send({ diasEntrega: 2 });

    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('PROVEEDOR_NO_ENCONTRADO');
  });

  describe('baja de un proveedor', () => {
    // Proveedor propio de estos casos, habitual de ABA-002 (producto 12), con un
    // pedido pendiente. Así los demás casos del archivo no se ven afectados.
    let idProveedor;
    let idPedido;

    beforeAll(async () => {
      const proveedor = await conEncargado('post', '/api/proveedores').send({ nombre: 'Proveedor temporal' });
      idProveedor = proveedor.body.datos.id_proveedor;
      await conEncargado('put', '/api/productos/12').send({ idProveedor });
      const pedido = await conEncargado('post', '/api/pedidos-compra').send({
        idProveedor,
        detalles: [{ idProducto: 12, cantidadPedida: 12 }],
      });
      idPedido = pedido.body.datos.id_pedido;
    });

    const activo = async (id) =>
      (await pool.query('SELECT activo FROM proveedor WHERE id_proveedor = $1', [id])).rows[0].activo;

    test('CP-CAT-10 (PC2): el encargado no puede dar de baja proveedores', async () => {
      const res = await conEncargado('delete', `/api/proveedores/${idProveedor}`);

      expect(res.status).toBe(403);
      expect(res.body.error.codigo).toBe('PC2_ROL_INSUFICIENTE');
      expect(await activo(idProveedor)).toBe(true);
    });

    test('CP-CAT-11: un proveedor con pedidos pendientes no se da de baja', async () => {
      const res = await conAdmin('delete', `/api/proveedores/${idProveedor}`);

      expect(res.status).toBe(409);
      expect(res.body.error.codigo).toBe('PROVEEDOR_CON_PEDIDOS_PENDIENTES');
      expect(res.body.error.mensaje).toContain(`#${idPedido}`);
      expect(await activo(idProveedor)).toBe(true);
    });

    test('CP-CAT-12: la baja deja sus productos sin proveedor, lo saca del listado y queda en la bitácora', async () => {
      await conEncargado('post', `/api/pedidos-compra/${idPedido}/cancelar`);

      const res = await conAdmin('delete', `/api/proveedores/${idProveedor}`);

      expect(res.status).toBe(200);
      expect(res.body.datos).toEqual({ idProveedor, desactivado: true, productosSinProveedor: 1 });
      const producto = await conEncargado('get', '/api/productos/12');
      expect(producto.body.datos.id_proveedor).toBeNull();
      const listado = await conEncargado('get', '/api/proveedores');
      expect(listado.body.datos.map((p) => p.id_proveedor)).not.toContain(idProveedor);
      const { rows } = await pool.query(
        `SELECT a.detalle, u.email FROM auditoria a JOIN usuario u USING (id_usuario)
          WHERE a.evento = 'PROVEEDOR_BAJA' ORDER BY a.id_auditoria DESC LIMIT 1`
      );
      expect(rows[0]).toEqual({
        detalle: 'Dio de baja al proveedor Proveedor temporal; quedaron sin proveedor habitual: ABA-002',
        email: 'admin@comercio.cl',
      });
    });

    test('CP-CAT-13: un proveedor dado de baja no admite pedidos, compras ni otra baja', async () => {
      const pedido = await conEncargado('post', '/api/pedidos-compra').send({
        idProveedor,
        detalles: [{ idProducto: 12, cantidadPedida: 12 }],
      });
      const compra = await conEncargado('post', '/api/movimientos').send({
        idProducto: 12,
        tipo: 'ENTRADA',
        cantidad: 5,
        motivo: 'COMPRA',
        idProveedor,
      });
      const otraBaja = await conAdmin('delete', `/api/proveedores/${idProveedor}`);

      [pedido, compra, otraBaja].forEach((res) => {
        expect(res.status).toBe(404);
        expect(res.body.error.codigo).toBe('PROVEEDOR_NO_ENCONTRADO');
      });
    });
  });
});

describe('CP-USU — Gestión de usuarios', () => {
  test('CP-USU-01 (PC2): el encargado no accede al módulo', async () => {
    const res = await conEncargado('get', '/api/usuarios');

    expect(res.status).toBe(403);
    expect(res.body.error.codigo).toBe('PC2_ROL_INSUFICIENTE');
  });

  test('CP-USU-02: el administrador lista los usuarios sin exponer el hash', async () => {
    const res = await conAdmin('get', '/api/usuarios');

    expect(res.status).toBe(200);
    expect(res.body.datos).toHaveLength(2);
    expect(res.body.datos[0].password_hash).toBeUndefined();
  });

  test('CP-USU-03: el alta de usuario permite iniciar sesión con sus credenciales', async () => {
    const creacion = await conAdmin('post', '/api/usuarios').send({
      nombre: 'Encargado de turno tarde',
      email: 'tarde@comercio.cl',
      password: 'ClaveSegura2026',
      rol: 'ENCARGADO',
    });

    const acceso = await request(app)
      .post('/api/auth/login')
      .send({ email: 'tarde@comercio.cl', password: 'ClaveSegura2026' });

    expect(creacion.status).toBe(201);
    expect(acceso.status).toBe(200);
    expect(acceso.body.datos.usuario.rol).toBe('ENCARGADO');
  });

  test('CP-USU-04 (PC3): una contraseña demasiado corta es rechazada', async () => {
    const res = await conAdmin('post', '/api/usuarios').send({
      nombre: 'Usuario de prueba',
      email: 'corto@comercio.cl',
      password: '123',
      rol: 'ENCARGADO',
    });

    expect(res.status).toBe(422);
    expect(res.body.error.detalles[0].campo).toBe('password');
  });

  test('CP-USU-05: un correo duplicado es rechazado con 409', async () => {
    const res = await conAdmin('post', '/api/usuarios').send({
      nombre: 'Duplicado',
      email: 'admin@comercio.cl',
      password: 'ClaveSegura2026',
      rol: 'ENCARGADO',
    });

    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('EMAIL_DUPLICADO');
  });

  test('CP-USU-06: el cambio de rol queda registrado en la bitácora', async () => {
    const { rows } = await pool.query(
      "SELECT id_usuario FROM usuario WHERE email = 'tarde@comercio.cl'"
    );
    const res = await conAdmin('put', `/api/usuarios/${rows[0].id_usuario}`).send({
      rol: 'ADMINISTRADOR',
    });

    const bitacora = await conAdmin('get', '/api/usuarios/auditoria/bitacora?evento=USUARIO_MODIFICACION');

    expect(res.status).toBe(200);
    expect(res.body.datos.rol).toBe('ADMINISTRADOR');
    expect(bitacora.body.total).toBeGreaterThanOrEqual(1);
    expect(bitacora.body.datos[0].detalle).toMatch(/rol → ADMINISTRADOR/);
  });

  test('CP-USU-07: el administrador no puede desactivar su propia cuenta', async () => {
    const perfil = await request(app).get('/api/auth/perfil').set('Authorization', `Bearer ${admin}`);

    const res = await conAdmin('delete', `/api/usuarios/${perfil.body.datos.id}`);

    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('AUTO_DESACTIVACION');
  });

  test('CP-USU-08: una cuenta desactivada no puede iniciar sesión', async () => {
    const { rows } = await pool.query(
      "SELECT id_usuario FROM usuario WHERE email = 'tarde@comercio.cl'"
    );
    await conAdmin('delete', `/api/usuarios/${rows[0].id_usuario}`);

    const acceso = await request(app)
      .post('/api/auth/login')
      .send({ email: 'tarde@comercio.cl', password: 'ClaveSegura2026' });

    expect(acceso.status).toBe(403);
    expect(acceso.body.error.codigo).toBe('PC1_CUENTA_INACTIVA');
  });

  test('CP-USU-09: un usuario inexistente devuelve 404', async () => {
    const res = await conAdmin('put', '/api/usuarios/9999').send({ nombre: 'Fantasma' });

    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('USUARIO_NO_ENCONTRADO');
  });

  describe('debe quedar al menos un administrador activo', () => {
    // Tras CP-USU-08, admin@comercio.cl es el único administrador activo.
    let idAdmin;
    let idRespaldo;
    let respaldo;

    beforeAll(async () => {
      const perfil = await conAdmin('get', '/api/auth/perfil');
      idAdmin = perfil.body.datos.id;
    });

    const estadoDe = async (id) =>
      (await pool.query('SELECT rol, activo FROM usuario WHERE id_usuario = $1', [id])).rows[0];
    const conRespaldo = (metodo, ruta) =>
      request(app)[metodo](ruta).set('Authorization', `Bearer ${respaldo}`);

    test('CP-USU-10: al único administrador activo no se le puede quitar el rol', async () => {
      const res = await conAdmin('put', `/api/usuarios/${idAdmin}`).send({ rol: 'ENCARGADO' });

      expect(res.status).toBe(409);
      expect(res.body.error.codigo).toBe('ULTIMO_ADMINISTRADOR');
      expect(await estadoDe(idAdmin)).toEqual({ rol: 'ADMINISTRADOR', activo: true });
    });

    test('CP-USU-11: con otro administrador activo, el rol sí se puede quitar', async () => {
      const alta = await conAdmin('post', '/api/usuarios').send({
        nombre: 'Administrador de respaldo',
        email: 'respaldo@comercio.cl',
        password: 'ClaveSegura2026',
        rol: 'ADMINISTRADOR',
      });
      idRespaldo = alta.body.datos.id_usuario;
      respaldo = await obtenerToken('respaldo@comercio.cl', 'ClaveSegura2026');

      const res = await conRespaldo('put', `/api/usuarios/${idAdmin}`).send({ rol: 'ENCARGADO' });

      expect(res.status).toBe(200);
      expect(await estadoDe(idAdmin)).toEqual({ rol: 'ENCARGADO', activo: true });
    });

    test('CP-USU-12: una sesión abierta antes de perder el rol no puede desactivar al último administrador', async () => {
      // El token de admin@comercio.cl todavía dice ADMINISTRADOR, aunque en la
      // base ya es ENCARGADO: la regla se revisa contra la base de datos.
      const res = await conAdmin('delete', `/api/usuarios/${idRespaldo}`);

      expect(res.status).toBe(409);
      expect(res.body.error.codigo).toBe('ULTIMO_ADMINISTRADOR');
      expect(await estadoDe(idRespaldo)).toEqual({ rol: 'ADMINISTRADOR', activo: true });

      const restituido = await conRespaldo('put', `/api/usuarios/${idAdmin}`).send({
        rol: 'ADMINISTRADOR',
      });
      expect(restituido.status).toBe(200);
    });

    test('CP-USU-13: tampoco se puede desactivar la propia cuenta editándola', async () => {
      const res = await conAdmin('put', `/api/usuarios/${idAdmin}`).send({ activo: false });

      expect(res.status).toBe(409);
      expect(res.body.error.codigo).toBe('AUTO_DESACTIVACION');
      expect(await estadoDe(idAdmin)).toEqual({ rol: 'ADMINISTRADOR', activo: true });
    });
  });
});

describe('CP-GEN — Comportamiento general de la API', () => {
  test('CP-GEN-01: el endpoint de salud responde sin autenticación', async () => {
    const res = await request(app).get('/api/salud');

    expect(res.status).toBe(200);
    expect(res.body.servicio).toBe('inventario-pymes-api');
  });

  test('CP-GEN-02: una ruta inexistente devuelve 404 con formato uniforme', async () => {
    const res = await conEncargado('get', '/api/no-existe');

    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('NO_ENCONTRADO');
  });

  test('CP-GEN-03: el catálogo se puede filtrar por categoría', async () => {
    const res = await conEncargado('get', '/api/productos?idCategoria=1');

    expect(res.status).toBe(200);
    res.body.datos.forEach((p) => expect(p.categoria).toBe('Ferretería'));
  });

  test('CP-GEN-04: el filtro de productos bajo el mínimo funciona', async () => {
    const res = await conEncargado('get', '/api/productos?soloAlertas=true');

    expect(res.status).toBe(200);
    res.body.datos.forEach((p) => expect(p.en_alerta).toBe(true));
  });

  test('CP-GEN-05: la edición de un producto conserva su stock actual', async () => {
    const antes = await conEncargado('get', '/api/productos/2');

    const res = await conEncargado('put', '/api/productos/2').send({
      nombre: 'Destornillador paleta 1/4" reforzado',
      stockMinimo: 12,
      stockActual: 9999,
    });

    expect(res.status).toBe(200);
    expect(res.body.datos.stock_minimo).toBe(12);
    expect(res.body.datos.stock_actual).toBe(antes.body.datos.stock_actual);
  });

  test('CP-GEN-06: no se registran movimientos sobre un producto dado de baja', async () => {
    await conAdmin('delete', '/api/productos/11');

    const res = await conEncargado('post', '/api/movimientos').send({
      idProducto: 11,
      tipo: 'ENTRADA',
      cantidad: 5,
      motivo: 'COMPRA',
      idProveedor: 1,
    });

    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('PRODUCTO_INACTIVO');
  });

  test('CP-GEN-07: la contraseña del seed corresponde a la documentada', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@comercio.cl', password: PASSWORD });

    expect(res.status).toBe(200);
  });
});

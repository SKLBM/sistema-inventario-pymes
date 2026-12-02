'use strict';

/**
 * Casos de prueba del endpoint GET /api/reposicion/sugerencias.
 *
 * Igual que en reposicion.serie.test.js, la sesión de PostgreSQL de este
 * archivo se fuerza a UTC para comprobar que el corte de los días en hora de
 * Chile no depende del servidor. El endpoint calcula con la fecha real, así que
 * los movimientos se siembran en horas de Chile relativas a hoy.
 */
process.env.PGOPTIONS = '-c TimeZone=UTC';

const jwt = require('jsonwebtoken');
const {
  app,
  pool,
  request,
  reiniciarBaseDatos,
  tokenAdmin,
  tokenEncargado,
} = require('./helpers');
const env = require('../src/config/env');
const movimientoService = require('../src/services/movimiento.service');
const productoService = require('../src/services/producto.service');
const reposicionService = require('../src/services/reposicion.service');

const { hoyEnChile } = reposicionService;

let admin;
let encargado;
let idUsuario;
let hoy;

const consultar = (query = '', token = encargado) =>
  request(app).get(`/api/reposicion/sugerencias${query}`).set('Authorization', `Bearer ${token}`);

/** Fecha 'AAAA-MM-DD' de hace n días respecto de hoy en Chile. */
function haceDias(n) {
  const fecha = new Date(`${hoy}T00:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() - n);
  return fecha.toISOString().slice(0, 10);
}

/**
 * Registra el movimiento con el servicio (el stock cambia y se valida como en
 * la API) y le asigna la hora de Chile indicada de hace n días.
 */
async function sembrar(idProducto, tipo, cantidad, diasAtras, hora = '12:00') {
  const { idMovimiento } = await movimientoService.registrar({
    idProducto,
    tipo,
    cantidad,
    motivo: tipo === 'ENTRADA' ? 'COMPRA' : 'VENTA',
    idUsuario,
  });
  await pool.query(
    `UPDATE movimiento SET fecha = ($2::date + $3::time) AT TIME ZONE 'America/Santiago'
      WHERE id_movimiento = $1`,
    [idMovimiento, haceDias(diasAtras), hora]
  );
}

const grupoEn = (res, nombre) => res.body.datos.proveedores.find((g) => g.nombre === nombre);
const productoEn = (res, sku) =>
  res.body.datos.proveedores.flatMap((g) => g.productos).find((p) => p.sku === sku);

beforeAll(async () => {
  await reiniciarBaseDatos();
  admin = await tokenAdmin();
  encargado = await tokenEncargado();
  hoy = await hoyEnChile();
  const { rows } = await pool.query(
    "SELECT id_usuario FROM usuario WHERE email = 'encargado@comercio.cl'"
  );
  idUsuario = rows[0].id_usuario;

  // BEB-001 (Distribuidora Santiago: R = 7, L = 2, pack de 6, mínimo 24). Recibe
  // 30 hace 20 días y vende 2 y 4 en días alternos: d = 3 y σ = √(20/19).
  // Le quedan 48 + 30 − 60 = 18.
  await sembrar(9, 'ENTRADA', 30, 20, '08:00');
  for (let dia = 20; dia >= 1; dia -= 1) {
    await sembrar(9, 'SALIDA', dia % 2 === 0 ? 2 : 4, dia);
  }

  // Sin proveedor habitual (R = 7, L = 1) ni precio: vende 1 diario durante 15 días.
  const sinProveedor = await productoService.crear({ sku: 'SUG-SINPROV', nombre: 'Sin proveedor' });
  await sembrar(sinProveedor.id_producto, 'ENTRADA', 20, 15, '08:00');
  for (let dia = 15; dia >= 1; dia -= 1) {
    await sembrar(sinProveedor.id_producto, 'SALIDA', 1, dia);
  }

  // Corte de día: la entrada de hace 15 días y la venta de ayer son a las 23:30
  // de Chile, que en UTC ya es el día siguiente.
  const corte = await productoService.crear({ sku: 'SUG-CORTE', nombre: 'Corte de día', idProveedor: 2 });
  await sembrar(corte.id_producto, 'ENTRADA', 40, 15, '23:30');
  for (let dia = 14; dia >= 2; dia -= 1) {
    await sembrar(corte.id_producto, 'SALIDA', 1, dia);
  }
  await sembrar(corte.id_producto, 'SALIDA', 2, 1, '23:30');

  // Quiebre: vende 2 diarios, se agota y pasa 4 días sin stock antes de reponer.
  const quiebre = await productoService.crear({
    sku: 'SUG-QUIEBRE',
    nombre: 'Con quiebre de stock',
    idProveedor: 3,
    unidadCompra: 5,
    precioCosto: 500,
  });
  await sembrar(quiebre.id_producto, 'ENTRADA', 20, 20, '08:00');
  for (let dia = 20; dia >= 11; dia -= 1) {
    await sembrar(quiebre.id_producto, 'SALIDA', 2, dia);
  }
  await sembrar(quiebre.id_producto, 'ENTRADA', 30, 6, '08:00');
  for (let dia = 6; dia >= 1; dia -= 1) {
    await sembrar(quiebre.id_producto, 'SALIDA', 2, dia);
  }
});

afterAll(() => pool.end());

describe('CP-SUG — Sugerencias de compra', () => {
  test('CP-SUG-01 (PC1): sin token la consulta es rechazada con 401', async () => {
    const res = await request(app).get('/api/reposicion/sugerencias');

    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('PC1_SIN_TOKEN');
  });

  test('CP-SUG-02 (PC2): ambos roles consultan y un rol fuera de la lista es rechazado', async () => {
    // Token válido, pero con un rol que no está entre los autorizados.
    const otroRol = jwt.sign(
      { sub: idUsuario, nombre: 'Rol desconocido', email: 'otro@comercio.cl', rol: 'INVITADO' },
      env.jwt.secret,
      { expiresIn: '5m' }
    );

    const deAdmin = await consultar('', admin);
    const deEncargado = await consultar('', encargado);
    const deOtroRol = await consultar('', otroRol);

    expect(deAdmin.status).toBe(200);
    expect(deEncargado.status).toBe(200);
    expect(deOtroRol.status).toBe(403);
    expect(deOtroRol.body.error.codigo).toBe('PC2_ROL_INSUFICIENTE');
  });

  test('CP-SUG-03 (PC3): una query inválida es rechazada con 422 indicando el campo', async () => {
    const casos = [
      ['?ventana=13', 'ventana'],
      ['?ventana=91', 'ventana'],
      ['?ventana=20.5', 'ventana'],
      ['?nivelServicio=0.93', 'nivelServicio'],
      ['?nivelServicio=alto', 'nivelServicio'],
      ['?idProveedor=0', 'idProveedor'],
    ];

    for (const [query, campo] of casos) {
      const res = await consultar(query);
      expect(res.status).toBe(422);
      expect(res.body.error.detalles[0].campo).toBe(campo);
    }
  });

  test('CP-SUG-04: sin query usa los valores por defecto y los informa en la respuesta', async () => {
    const res = await consultar();
    const otra = await consultar('?ventana=56&nivelServicio=0.99');

    expect(res.status).toBe(200);
    expect(res.body.datos.parametros).toEqual({
      hoy,
      ventanaDias: 28,
      ventanaDesde: haceDias(28),
      ventanaHasta: haceDias(1),
      nivelServicio: 0.95,
      z: 1.645,
      minDiasValidos: 14,
      zonaHoraria: 'America/Santiago',
      idProveedor: null,
      sinProveedor: { frecuenciaPedidoDias: 7, diasEntrega: 1 },
    });
    expect(otra.body.datos.parametros).toMatchObject({
      ventanaDias: 56,
      ventanaDesde: haceDias(56),
      nivelServicio: 0.99,
      z: 2.326,
    });
    expect(productoEn(otra, 'BEB-001').z).toBe(2.326);

    // Llamado sin argumentos (como lo hará el script de demo), el servicio usa los mismos valores.
    const directo = await reposicionService.sugerencias();
    expect(directo.parametros).toEqual(res.body.datos.parametros);
  });

  test('CP-SUG-05: los productos se agrupan por proveedor, con "Sin proveedor" al final', async () => {
    const res = await consultar();

    expect(res.body.datos.proveedores.map((g) => g.nombre)).toEqual([
      'Comercial El Maestro SpA',
      'Distribuidora Santiago Ltda.',
      'Importadora Andina',
      'Sin proveedor',
    ]);
    expect(grupoEn(res, 'Distribuidora Santiago Ltda.')).toMatchObject({
      idProveedor: 1,
      sinProveedor: false,
      frecuenciaPedidoDias: 7,
      diasEntrega: 2,
      totalUnidades: 18,
      costoEstimado: 23220,
      productosSinPrecio: 0,
    });
    expect(grupoEn(res, 'Distribuidora Santiago Ltda.').productos).toHaveLength(6);
    // R y L por defecto; el producto no tiene precio, así que no suma al costo.
    expect(grupoEn(res, 'Sin proveedor')).toMatchObject({
      idProveedor: null,
      sinProveedor: true,
      frecuenciaPedidoDias: 7,
      diasEntrega: 1,
      totalUnidades: 3,
      costoEstimado: 0,
      productosSinPrecio: 1,
    });
    expect(productoEn(res, 'SUG-SINPROV').explicacion).toContain(
      'Como no tiene proveedor habitual, se asume que pides cada 7 días y que la entrega demora 1 día'
    );
  });

  test('CP-SUG-06: cada producto trae todos los valores intermedios del cálculo', async () => {
    const res = await consultar();

    expect(productoEn(res, 'BEB-001')).toEqual({
      idProducto: 9,
      sku: 'BEB-001',
      nombre: 'Bebida cola 1,5 L',
      stockActual: 18,
      enCamino: 0,
      posicion: 18,
      diasValidos: 20,
      diasExcluidos: 0,
      diasConVenta: 20,
      ventaDiaria: 3,
      desviacion: 1.026,
      frecuenciaPedidoDias: 7,
      diasEntrega: 2,
      diasCobertura: 9,
      z: 1.645,
      stockSeguridad: 5.0632,
      nivelObjetivoSinTope: 33,
      topeVencimiento: null,
      nivelObjetivo: 33,
      cantidadBruta: 15,
      unidadCompra: 6,
      cantidadSugerida: 18,
      packs: 3,
      vidaUtilDias: null,
      minimoActual: 24,
      minimoSugerido: 9,
      precioCosto: 1290,
      costoEstimado: 23220,
      estado: 'PEDIR',
      avisos: [],
      explicacion:
        'En los últimos 20 días vendiste en promedio 3,0 unidades al día.\n' +
        'Le pides a este proveedor cada 7 días y demora 2 días en entregar, así que necesitas ' +
        'mercadería para 9 días.\n' +
        'En esos 9 días esperas vender 27 unidades; sumando 5,1 de reserva por si vendes más de ' +
        'lo normal, necesitas 33 (redondeado hacia arriba).\n' +
        'Tienes 18 en stock, así que te faltan 15 para llegar a 33: se sugiere pedir 18 (3 packs de 6).',
    });
  });

  test('CP-SUG-07: los días se cortan en hora de Chile aunque la sesión de la base esté en UTC', async () => {
    const res = await consultar();

    // Con el corte en UTC la ventana partiría un día después (14 días) y la venta
    // de ayer a las 23:30 caería hoy, fuera de la ventana: d sería 13 / 14.
    expect(productoEn(res, 'SUG-CORTE')).toMatchObject({
      diasValidos: 15,
      diasConVenta: 14,
      ventaDiaria: 1,
    });
  });

  test('CP-SUG-08: los días sin stock en todo el día se excluyen del cálculo y se informan', async () => {
    const res = await consultar();

    // Contando los 4 días sin stock, la venta diaria sería 32 / 20 = 1,6 en vez de 2.
    expect(productoEn(res, 'SUG-QUIEBRE')).toMatchObject({
      diasValidos: 16,
      diasExcluidos: 4,
      ventaDiaria: 2,
      desviacion: 0,
      nivelObjetivo: 38,
      cantidadBruta: 20,
      cantidadSugerida: 20,
      packs: 4,
      costoEstimado: 10000,
      estado: 'PEDIR',
      avisos: ['DIAS_EXCLUIDOS'],
    });
    expect(grupoEn(res, 'Importadora Andina')).toMatchObject({
      totalUnidades: 20,
      costoEstimado: 10000,
    });
  });

  test('CP-SUG-09: sin historial no se sugiere cantidad, y los productos inactivos no aparecen', async () => {
    await productoService.desactivar(3); // FER-003

    const res = await consultar();
    const sinHistorial = productoEn(res, 'FER-001');

    expect(sinHistorial).toMatchObject({
      diasValidos: 0,
      estado: 'SIN_HISTORIAL',
      cantidadSugerida: null,
      minimoSugerido: null,
      costoEstimado: null,
    });
    expect(sinHistorial.explicacion).toBe(
      'Todavía no tiene ventas registradas para calcular: decide la cantidad a mano.'
    );
    expect(productoEn(res, 'FER-003')).toBeUndefined();
  });

  test('CP-SUG-10: el filtro por proveedor deja solo su grupo y uno inexistente da 404', async () => {
    const res = await consultar('?idProveedor=3');
    const inexistente = await consultar('?idProveedor=999');

    expect(res.status).toBe(200);
    expect(res.body.datos.parametros.idProveedor).toBe(3);
    expect(res.body.datos.proveedores.map((g) => g.nombre)).toEqual(['Importadora Andina']);
    expect(inexistente.status).toBe(404);
    expect(inexistente.body.error.codigo).toBe('PROVEEDOR_NO_ENCONTRADO');

    // Un proveedor sin productos activos no tiene nada que sugerir.
    const nuevo = await request(app)
      .post('/api/proveedores')
      .set('Authorization', `Bearer ${encargado}`)
      .send({ nombre: 'Proveedor sin productos' });
    const vacio = await consultar(`?idProveedor=${nuevo.body.datos.id_proveedor}`);
    expect(vacio.status).toBe(200);
    expect(vacio.body.datos.proveedores).toEqual([]);
  });

  test('CP-SUG-11: lo de pedidos pendientes cuenta como en camino; lo recibido o cancelado, no', async () => {
    // Se insertan directamente para probar solo la suma de lo pendiente.
    const { rows } = await pool.query(
      `INSERT INTO pedido_compra (id_proveedor, id_usuario, estado, recibido_en)
       VALUES (1, $1, 'PENDIENTE', NULL), (1, $1, 'RECIBIDO', NOW()), (1, $1, 'CANCELADO', NULL)
       RETURNING id_pedido`,
      [idUsuario]
    );
    await pool.query(
      `INSERT INTO pedido_compra_detalle (id_pedido, id_producto, cantidad_sugerida, cantidad_pedida)
       VALUES ($1, 9, 18, 12), ($2, 9, 18, 50), ($3, 9, 18, 50)`,
      rows.map((fila) => fila.id_pedido)
    );

    const res = await consultar();
    const bebida = productoEn(res, 'BEB-001');

    // 18 en stock y 12 en camino: faltan 33 − 30 = 3, que se redondean a un pack de 6.
    expect(bebida).toMatchObject({
      enCamino: 12,
      posicion: 30,
      cantidadBruta: 3,
      cantidadSugerida: 6,
      packs: 1,
    });
    expect(bebida.explicacion).toContain(
      '\nTienes 18 en stock y 12 en camino, así que te faltan 3 para llegar a 33: se sugiere pedir 6 (1 pack de 6).'
    );
  });

  test('CP-SUG-12: la sugerencia usa un número fijo de consultas, sin importar cuántos productos haya', async () => {
    const { rows } = await pool.query('SELECT COUNT(*)::int AS total FROM producto WHERE activo');
    const espia = jest.spyOn(pool, 'query');

    try {
      await consultar();
      const sinFiltro = espia.mock.calls.length;
      espia.mockClear();
      await consultar('?idProveedor=1');
      const conFiltro = espia.mock.calls.length;

      expect(rows[0].total).toBe(14);
      // Fecha de hoy, productos y serie diaria; con filtro, además el proveedor.
      expect(sinFiltro).toBe(3);
      expect(conFiltro).toBe(4);
    } finally {
      espia.mockRestore();
    }
  });
});

'use strict';

/**
 * Datos de demostración del módulo de sugerencia de compra.
 *
 * Simula 60 días de ventas con patrones distintos para que la vista Sugerencia
 * de compra muestre todos sus casos: venta estable, venta esporádica, quiebre
 * de stock, producto sin rotación, perecible, producto nuevo sin historial
 * suficiente y producto sin proveedor habitual. Al final deja un pedido en
 * camino.
 *
 * Usa los mismos servicios que la API, así que el stock, las alertas y los
 * pedidos salen de la lógica real. Los movimientos se registran en orden
 * cronológico y después se fechan en hora de Chile. Las cantidades vienen de
 * un generador pseudoaleatorio con semilla fija: cada ejecución produce el
 * mismo historial, relativo al día en que se corre.
 *
 * Uso:  npm run db:setup              (parte de los datos iniciales)
 *       npm run db:demo-reposicion
 */
const { pool } = require('../src/config/db');
const reposicion = require('../src/config/reposicion');
const movimientoService = require('../src/services/movimiento.service');
const productoService = require('../src/services/producto.service');
const pedidoService = require('../src/services/pedido.service');
const reposicionService = require('../src/services/reposicion.service');

const DIAS = 60;

// Generador pseudoaleatorio con semilla fija (mulberry32).
function generador(semilla) {
  let estado = semilla >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const azar = generador(2026);
const entre = (min, max) => min + Math.floor(azar() * (max - min + 1));

// Productos nuevos que necesita la demostración (el seed base no tiene perecibles).
const PRODUCTOS_NUEVOS = [
  {
    sku: 'ABA-003',
    nombre: 'Pan de molde blanco 750 g',
    idCategoria: 5,
    idProveedor: 1,
    precioCosto: 1890,
    stockMinimo: 15,
    unidadCompra: 10,
    vidaUtilDias: 6,
  },
  {
    sku: 'ABA-004',
    nombre: 'Yogur batido frutilla 1 L',
    idCategoria: 5,
    idProveedor: 1,
    precioCosto: 1290,
    stockMinimo: 6,
    unidadCompra: 6,
    vidaUtilDias: 20,
  },
  // Sin proveedor habitual ni precio de costo: se compra en el mayorista.
  { sku: 'ELE-004', nombre: 'Pilas AA alcalinas (pack de 4)', idCategoria: 2, stockMinimo: 4 },
];

/**
 * Escenario de cada producto: demanda del día (d = días atrás) y política de
 * reposición: si al abrir el stock está en el punto de pedido o bajo él, llega
 * mercadería hasta el nivel indicado, redondeada al pack.
 */
const ESCENARIOS = {
  // Venta estable.
  'BEB-001': { demanda: () => entre(6, 10), puntoPedido: 30, nivel: 96 },
  'BEB-002': { demanda: () => entre(4, 9), puntoPedido: 24, nivel: 90, merma: 0.05 },
  'ABA-001': { demanda: () => entre(3, 6), puntoPedido: 15, nivel: 70 },
  'ASE-001': { demanda: () => entre(1, 4), puntoPedido: 12, nivel: 48 },
  'ABA-002': { demanda: () => entre(1, 3), puntoPedido: 10, nivel: 48 },
  'ELE-003': { demanda: () => entre(0, 3), puntoPedido: 15, nivel: 50 },
  'FER-003': { demanda: () => entre(0, 2), puntoPedido: 15, nivel: 40 },
  // Quiebre de stock: desde hace 26 días, el primer pedido llega con 8 días de
  // atraso, así que el producto se agota y pasa días completos sin stock.
  'ELE-001': { demanda: () => entre(3, 6), puntoPedido: 15, nivel: 80, atraso: { desde: 26, dias: 8 } },
  // Venta esporádica: vende pocos días.
  'FER-001': { demanda: () => (azar() < 0.18 ? entre(1, 2) : 0), puntoPedido: 3, nivel: 12 },
  'FER-002': { demanda: () => (azar() < 0.4 ? 1 : 0), puntoPedido: 10, nivel: 36 },
  'ASE-002': { demanda: () => (azar() < 0.5 ? entre(1, 2) : 0), puntoPedido: 6, nivel: 24 },
  // Sin rotación: llegó mercadería hace 60 días y no se ha vendido.
  'ELE-002': { demanda: () => 0, compraInicial: 100 },
  // Perecible: venta alta, reposición en lotes chicos y vencimientos semanales.
  'ABA-003': { demanda: () => entre(8, 13), puntoPedido: 20, nivel: 50, vencimientos: true },
  // Sin proveedor habitual.
  'ELE-004': { demanda: () => entre(1, 3), puntoPedido: 4, nivel: 24 },
  // Producto nuevo: recién lleva 9 días a la venta.
  'ABA-004': { demanda: () => entre(2, 4), puntoPedido: 6, nivel: 30, desde: 9 },
};

async function main() {
  const { rows: existentes } = await pool.query('SELECT COUNT(*)::int AS total FROM movimiento');
  if (existentes[0].total > 0) {
    throw new Error('La base ya tiene movimientos: ejecute primero "npm run db:setup".');
  }
  const { rows: usuarios } = await pool.query(
    "SELECT id_usuario FROM usuario WHERE rol = 'ENCARGADO' ORDER BY id_usuario LIMIT 1"
  );
  const idUsuario = usuarios[0].id_usuario;

  for (const datos of PRODUCTOS_NUEVOS) {
    await productoService.crear(datos);
  }
  const { rows: productos } = await pool.query(
    'SELECT id_producto, sku, stock_actual, id_proveedor, unidad_compra FROM producto WHERE activo'
  );
  const porSku = Object.fromEntries(productos.map((p) => [p.sku, { ...p }]));

  const hoy = await reposicionService.hoyEnChile();
  const fechas = { ids: [], dias: [], horas: [] };

  /** Registra el movimiento con el servicio y anota la fecha y hora de Chile que le corresponde. */
  async function registrar(producto, tipo, cantidad, diasAtras, hora, motivo) {
    const resultado = await movimientoService.registrar({
      idProducto: producto.id_producto,
      tipo,
      cantidad,
      motivo,
      idProveedor: tipo === 'ENTRADA' ? producto.id_proveedor : null,
      idUsuario,
      observacion: tipo === 'ENTRADA' ? 'Reposición (demostración)' : null,
    });
    producto.stock_actual = resultado.stockResultante;
    fechas.ids.push(resultado.idMovimiento);
    fechas.dias.push(diasAtras);
    fechas.horas.push(hora);
  }

  const redondearAlPack = (cantidad, pack) => Math.ceil(cantidad / pack) * pack;
  const atrasos = new Map();

  for (let dia = DIAS; dia >= 1; dia -= 1) {
    for (const [sku, escenario] of Object.entries(ESCENARIOS)) {
      const producto = porSku[sku];
      if (escenario.desde && dia > escenario.desde) continue;

      // Mercadería inicial de los productos que parten en este día.
      if (dia === (escenario.desde ?? DIAS) && escenario.compraInicial) {
        await registrar(producto, 'ENTRADA', escenario.compraInicial, dia, '08:00', 'COMPRA');
      }

      // Reposición al abrir, salvo mientras dura el atraso del proveedor.
      let reponer = escenario.nivel && producto.stock_actual <= escenario.puntoPedido;
      if (reponer && escenario.atraso && dia <= escenario.atraso.desde) {
        if (!atrasos.has(sku)) atrasos.set(sku, dia - escenario.atraso.dias);
        if (dia > atrasos.get(sku)) reponer = false;
      }
      if (reponer) {
        const cantidad = redondearAlPack(escenario.nivel - producto.stock_actual, producto.unidad_compra);
        await registrar(producto, 'ENTRADA', cantidad, dia, '08:00', 'COMPRA');
      }

      // Venta del día: sin stock no se vende (demanda censurada).
      const venta = Math.min(escenario.demanda(dia), producto.stock_actual);
      if (venta > 0) {
        await registrar(producto, 'SALIDA', venta, dia, `${entre(10, 19)}:${entre(10, 59)}`, 'VENTA');
      }

      // Salidas que no son venta: no cuentan como demanda.
      if (escenario.merma && azar() < escenario.merma && producto.stock_actual > 0) {
        await registrar(producto, 'SALIDA', 1, dia, '20:00', 'MERMA');
      }
      if (escenario.vencimientos && dia % 6 === 0 && producto.stock_actual > 0) {
        const vencidos = Math.min(entre(2, 4), producto.stock_actual);
        await registrar(producto, 'SALIDA', vencidos, dia, '21:00', 'VENCIMIENTO');
      }
    }
  }

  // Se fechan todos los movimientos de una vez, en hora de Chile.
  await pool.query(
    `UPDATE movimiento m
        SET fecha = (($1::date - v.dias) + v.hora::time) AT TIME ZONE $5
       FROM unnest($2::int[], $3::int[], $4::text[]) AS v (id, dias, hora)
      WHERE m.id_movimiento = v.id`,
    [hoy, fechas.ids, fechas.dias, fechas.horas, reposicion.zonaHoraria]
  );

  // Un pedido en camino: el arroz, con la cantidad que sugiere el sistema.
  const antes = await reposicionService.sugerencias();
  const arroz = antes.proveedores.flatMap((g) => g.productos).find((p) => p.sku === 'ABA-001');
  const pedido = await pedidoService.crear(
    {
      idProveedor: porSku['ABA-001'].id_proveedor,
      observacion: 'Pedido semanal (demostración)',
      detalles: [
        {
          idProducto: arroz.idProducto,
          cantidadPedida: arroz.cantidadSugerida || 30,
          cantidadSugerida: arroz.cantidadSugerida,
        },
      ],
    },
    { id: idUsuario }
  );

  const { proveedores } = await reposicionService.sugerencias();
  const { rows: totales } = await pool.query(
    `SELECT (SELECT COUNT(*) FROM movimiento)::int AS movimientos,
            (SELECT COUNT(*) FROM alerta WHERE estado = 'ACTIVA')::int AS alertas`
  );

  console.log(
    `[demo] ${totales[0].movimientos} movimientos en los ${DIAS} días anteriores a hoy (${hoy}).`
  );
  console.log(`[demo] ${totales[0].alertas} alertas activas; pedido #${pedido.id_pedido} en camino.`);
  console.log('[demo] Sugerencia con los parámetros por defecto:');
  proveedores.forEach((grupo) => {
    console.log(`  ${grupo.nombre}`);
    grupo.productos.forEach((p) => {
      const avisos = p.avisos.length > 0 ? ` (${p.avisos.join(', ')})` : '';
      console.log(`    ${p.sku.padEnd(8)} ${p.estado.padEnd(14)} Q = ${p.cantidadSugerida ?? '—'}${avisos}`);
    });
  });

  await pool.end();
}

main().catch(async (error) => {
  console.error('[demo] Error:', error.message);
  await pool.end();
  process.exit(1);
});

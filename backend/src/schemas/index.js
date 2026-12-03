'use strict';

const { z } = require('zod');
const reposicion = require('../config/reposicion');

/**
 * Esquemas de validación de entrada (PC3).
 *
 * Definen tipos, campos obligatorios y rangos admitidos para cada operación.
 * El middleware `validar` los aplica antes de que la solicitud alcance la capa
 * de negocio, de modo que ningún dato inválido llegue a la base de datos.
 */

const idParam = z.object({
  id: z.coerce.number().int().positive('El identificador debe ser un número positivo.'),
});

const login = z.object({
  email: z.string().trim().email('Debe ingresar un correo electrónico válido.'),
  password: z.string().min(1, 'La contraseña es obligatoria.'),
});

// Campos editables del producto, sin valores por defecto. Zod 4 aplica los
// .default() incluso dentro de .partial(), por lo que la edición no puede
// derivar del esquema de alta: un campo omitido debe conservar su valor actual.
const camposProducto = {
  sku: z
    .string()
    .trim()
    .min(2, 'El SKU debe tener al menos 2 caracteres.')
    .max(40, 'El SKU no puede superar los 40 caracteres.'),
  nombre: z
    .string()
    .trim()
    .min(2, 'El nombre del producto es obligatorio.')
    .max(160, 'El nombre no puede superar los 160 caracteres.'),
  idCategoria: z.coerce.number().int().positive().nullable(),
  precioCosto: z.coerce.number().min(0, 'El precio de costo no puede ser negativo.'),
  stockMinimo: z.coerce
    .number()
    .int('El stock mínimo debe ser un número entero.')
    .min(0, 'El stock mínimo no puede ser negativo.'),
  // Datos de compra que usa la sugerencia de compra.
  idProveedor: z.coerce.number().int().positive().nullable(),
  unidadCompra: z.coerce
    .number()
    .int('La unidad de compra debe ser un número entero.')
    .positive('La unidad de compra debe ser mayor que cero.')
    .max(10000, 'La unidad de compra no puede superar las 10.000 unidades.'),
  vidaUtilDias: z.coerce
    .number()
    .int('La vida útil debe ser un número entero de días.')
    .positive('La vida útil debe ser mayor que cero.')
    .max(3650, 'La vida útil no puede superar los 3.650 días.')
    .nullable(),
};

const crearProducto = z.object({
  ...camposProducto,
  idCategoria: camposProducto.idCategoria.optional(),
  precioCosto: camposProducto.precioCosto.default(0),
  stockActual: z.coerce
    .number()
    .int('El stock debe ser un número entero.')
    .min(0, 'El stock inicial no puede ser negativo.')
    .default(0),
  stockMinimo: camposProducto.stockMinimo.default(0),
  idProveedor: camposProducto.idProveedor.optional(),
  unidadCompra: camposProducto.unidadCompra.default(1),
  vidaUtilDias: camposProducto.vidaUtilDias.optional(),
});

// El stock actual no forma parte de la edición: solo cambia mediante movimientos.
const actualizarProducto = z.object(camposProducto).partial();

// Motivos admitidos según el tipo de movimiento. Solo la venta cuenta como
// demanda en la sugerencia de compra.
const MOTIVOS_SALIDA = ['VENTA', 'MERMA', 'VENCIMIENTO', 'DEVOLUCION', 'AJUSTE'];
const MOTIVOS_ENTRADA = ['COMPRA', 'DEVOLUCION', 'AJUSTE'];

const registrarMovimiento = z
  .object({
    idProducto: z.coerce.number().int().positive('Debe indicar un producto válido.'),
    tipo: z.enum(['ENTRADA', 'SALIDA'], {
      message: 'El tipo de movimiento debe ser ENTRADA o SALIDA.',
    }),
    // PC3 - la cantidad debe ser un entero estrictamente mayor que cero.
    cantidad: z.coerce
      .number()
      .int('La cantidad debe ser un número entero.')
      .positive('La cantidad debe ser mayor que cero.'),
    // Una salida sin motivo se registra como venta (lo completa el servicio).
    motivo: z
      .enum([...new Set([...MOTIVOS_SALIDA, ...MOTIVOS_ENTRADA])])
      .nullable()
      .optional(),
    idProveedor: z.coerce.number().int().positive().nullable().optional(),
    observacion: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (datos) =>
      !datos.motivo ||
      (datos.tipo === 'SALIDA' ? MOTIVOS_SALIDA : MOTIVOS_ENTRADA).includes(datos.motivo),
    { message: 'El motivo no corresponde al tipo de movimiento.', path: ['motivo'] }
  )
  // Solo la compra viene de un proveedor: la exige y no la admite en otros
  // motivos (un ajuste o una devolución de cliente no tienen proveedor).
  .refine((datos) => !esCompra(datos) || datos.idProveedor, {
    message: 'Debe indicar el proveedor de la compra.',
    path: ['idProveedor'],
  })
  .refine((datos) => !datos.idProveedor || esCompra(datos), {
    message: 'Solo las compras a proveedor llevan proveedor.',
    path: ['idProveedor'],
  });

function esCompra(datos) {
  return datos.tipo === 'ENTRADA' && datos.motivo === 'COMPRA';
}

const filtroMovimientos = z.object({
  idProducto: z.coerce.number().int().positive().optional(),
  tipo: z.enum(['ENTRADA', 'SALIDA']).optional(),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha esperado: AAAA-MM-DD.').optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha esperado: AAAA-MM-DD.').optional(),
  limite: z.coerce.number().int().positive().max(1000).default(100),
});

const filtroProductos = z.object({
  buscar: z.string().trim().min(1).optional(),
  idCategoria: z.coerce.number().int().positive().optional(),
  soloAlertas: z
    .enum(['true', 'false'])
    .transform((valor) => valor === 'true')
    .optional(),
});

const filtroReportes = z.object({
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha esperado: AAAA-MM-DD.').optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha esperado: AAAA-MM-DD.').optional(),
  idCategoria: z.coerce.number().int().positive().optional(),
  tipo: z.enum(['ENTRADA', 'SALIDA']).optional(),
});

const crearUsuario = z.object({
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(120),
  email: z.string().trim().email('Debe ingresar un correo electrónico válido.'),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(72, 'La contraseña no puede superar los 72 caracteres.'),
  rol: z.enum(['ADMINISTRADOR', 'ENCARGADO'], {
    message: 'El rol debe ser ADMINISTRADOR o ENCARGADO.',
  }),
});

const actualizarUsuario = z.object({
  nombre: z.string().trim().min(3).max(120).optional(),
  password: z.string().min(8).max(72).optional(),
  rol: z.enum(['ADMINISTRADOR', 'ENCARGADO']).optional(),
  activo: z.boolean().optional(),
});

const crearCategoria = z.object({
  nombre: z.string().trim().min(2, 'El nombre de la categoría es obligatorio.').max(80),
  descripcion: z.string().trim().max(400).nullable().optional(),
});

// Igual que en productos, la edición usa los campos sin valores por defecto.
const camposProveedor = {
  nombre: z.string().trim().min(2, 'El nombre del proveedor es obligatorio.').max(120),
  contacto: z.string().trim().max(120).nullable(),
  telefono: z.string().trim().max(40).nullable(),
  // Revisión periódica: cada cuántos días se le hace pedido (R) y cuántos días
  // demora en entregar (L; 0 si se compra en un mayorista).
  frecuenciaPedidoDias: z.coerce
    .number()
    .int('La frecuencia de pedido debe ser un número entero de días.')
    .min(1, 'La frecuencia de pedido debe ser de al menos 1 día.')
    .max(365, 'La frecuencia de pedido no puede superar los 365 días.'),
  diasEntrega: z.coerce
    .number()
    .int('Los días de entrega deben ser un número entero.')
    .min(0, 'Los días de entrega no pueden ser negativos.')
    .max(365, 'Los días de entrega no pueden superar los 365 días.'),
};

const crearProveedor = z.object({
  ...camposProveedor,
  contacto: camposProveedor.contacto.optional(),
  telefono: camposProveedor.telefono.optional(),
  frecuenciaPedidoDias: camposProveedor.frecuenciaPedidoDias.default(
    reposicion.frecuenciaPedidoDias
  ),
  diasEntrega: camposProveedor.diasEntrega.default(reposicion.diasEntrega),
});

const actualizarProveedor = z.object(camposProveedor).partial();

// Niveles de servicio admitidos (los de la tabla de factores z), escritos con
// coma decimal para los mensajes.
const nivelesServicio = [...reposicion.factoresZ.keys()].map((nivel) =>
  nivel.toFixed(2).replace('.', ',')
);

const filtroSugerencias = z.object({
  idProveedor: z.coerce.number().int().positive().optional(),
  ventana: z.coerce
    .number()
    .int('La ventana debe ser un número entero de días.')
    .min(reposicion.ventanaMinima, `La ventana debe ser de al menos ${reposicion.ventanaMinima} días.`)
    .max(reposicion.ventanaMaxima, `La ventana no puede superar los ${reposicion.ventanaMaxima} días.`)
    .default(reposicion.ventanaDias),
  nivelServicio: z.coerce
    .number()
    .refine((nivel) => reposicion.factoresZ.has(nivel), {
      message: `El nivel de servicio debe ser ${nivelesServicio.slice(0, -1).join(', ')} o ${nivelesServicio.at(-1)}.`,
    })
    .default(reposicion.nivelServicio),
});

// Pedidos de compra. Las líneas identifican el producto y no pueden repetirlo.
const idProductoLinea = z.coerce.number().int().positive('Debe indicar un producto válido.');
const sinProductosRepetidos = (lineas) =>
  new Set(lineas.map((linea) => linea.idProducto)).size === lineas.length;

const crearPedido = z.object({
  idProveedor: z.coerce.number().int().positive('Debe indicar un proveedor válido.'),
  observacion: z.string().trim().max(500).nullable().optional(),
  detalles: z
    .array(
      z.object({
        idProducto: idProductoLinea,
        cantidadPedida: z.coerce
          .number()
          .int('La cantidad pedida debe ser un número entero.')
          .positive('La cantidad pedida debe ser mayor que cero.')
          .max(100000, 'La cantidad pedida no puede superar las 100.000 unidades.'),
        // Lo que propuso el sistema (null si no había sugerencia), para medir
        // cuánto la corrige el usuario.
        cantidadSugerida: z.coerce.number().int().min(0).nullable().optional(),
      })
    )
    .min(1, 'El pedido debe tener al menos un producto.')
    .max(500, 'El pedido no puede tener más de 500 productos.')
    .refine(sinProductosRepetidos, { message: 'Un producto no puede repetirse en el pedido.' }),
});

const recibirPedido = z.object({
  detalles: z
    .array(
      z.object({
        idProducto: idProductoLinea,
        cantidadRecibida: z.coerce
          .number()
          .int('La cantidad recibida debe ser un número entero.')
          .min(0, 'La cantidad recibida no puede ser negativa.')
          .max(100000, 'La cantidad recibida no puede superar las 100.000 unidades.'),
      })
    )
    .min(1, 'Debe indicar las cantidades recibidas.')
    .refine(sinProductosRepetidos, { message: 'Un producto no puede repetirse en la recepción.' }),
});

// El estado se acepta en mayúsculas o minúsculas (?estado=pendiente).
const filtroPedidos = z.object({
  estado: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(
      z.enum(['PENDIENTE', 'RECIBIDO', 'CANCELADO', 'TODOS'], {
        message: 'El estado debe ser PENDIENTE, RECIBIDO, CANCELADO o TODOS.',
      })
    )
    .default('PENDIENTE'),
});

module.exports = {
  idParam,
  login,
  crearProducto,
  actualizarProducto,
  registrarMovimiento,
  filtroMovimientos,
  filtroProductos,
  filtroReportes,
  crearUsuario,
  actualizarUsuario,
  crearCategoria,
  crearProveedor,
  actualizarProveedor,
  filtroSugerencias,
  crearPedido,
  recibirPedido,
  filtroPedidos,
};

'use strict';

/**
 * Parámetros por defecto del módulo de sugerencia de compra.
 *
 * El método es de revisión periódica por proveedor: cada R días se le hace un
 * pedido, que llega L días después, de modo que cada pedido debe cubrir R + L
 * días de venta más un stock de seguridad (docs/modulo-sugerencia-compra.md).
 */
const reposicion = {
  // Los días de venta se cortan en hora de Chile, sin importar la zona horaria
  // del servidor de base de datos.
  zonaHoraria: 'America/Santiago',

  // Días completos anteriores a hoy que se usan para estimar la venta diaria.
  ventanaDias: 28,
  ventanaMinima: 14,
  ventanaMaxima: 90,

  // Con menos días válidos que estos no hay historial suficiente para sugerir.
  minDiasValidos: 14,

  // Nivel de servicio por defecto y factor z de cada nivel admitido.
  nivelServicio: 0.95,
  factoresZ: new Map([
    [0.9, 1.282],
    [0.95, 1.645],
    [0.97, 1.881],
    [0.98, 2.054],
    [0.99, 2.326],
  ]),

  // R y L por defecto: se usan al crear un proveedor sin indicarlos y para los
  // productos sin proveedor habitual (grupo "Sin proveedor").
  frecuenciaPedidoDias: 7,
  diasEntrega: 1,
};

module.exports = reposicion;

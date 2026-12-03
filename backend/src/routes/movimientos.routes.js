'use strict';

const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { validar } = require('../middleware/validate');
const { autenticar, autorizar } = require('../middleware/auth');
const esquemas = require('../schemas');
const movimientoService = require('../services/movimiento.service');
const { obtenerProveedor } = require('../services/catalogo.service');

const router = express.Router();

router.use(autenticar);

// GET /api/movimientos — historial con filtros por producto, tipo y fechas
router.get(
  '/',
  validar(esquemas.filtroMovimientos, 'query'),
  asyncHandler(async (req, res) => {
    const { idProducto, tipo, desde, hasta, limite } = req.datosQuery;
    const movimientos = await movimientoService.listar({
      idProducto: idProducto ?? null,
      tipo: tipo ?? null,
      desde: desde ?? null,
      hasta: hasta ?? null,
      limite,
    });
    res.json({ ok: true, total: movimientos.length, datos: movimientos });
  })
);

/**
 * POST /api/movimientos — registro de una entrada o salida de inventario.
 *
 * Es la operación central del sistema: recorre los puntos de control PC3
 * (validación), PC4 (stock disponible), PC5 (umbral mínimo) y PC6 (integridad
 * transaccional).
 */
router.post(
  '/',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.registrarMovimiento),
  asyncHandler(async (req, res) => {
    // Una compra manual se asocia a un proveedor activo. La recepción de pedidos
    // no pasa por aquí: recibe aunque el proveedor se haya desactivado después.
    if (req.body.idProveedor) {
      await obtenerProveedor(req.body.idProveedor);
    }
    const resultado = await movimientoService.registrar({
      ...req.body,
      idUsuario: req.usuario.id,
    });
    res.status(201).json({ ok: true, datos: resultado });
  })
);

module.exports = router;

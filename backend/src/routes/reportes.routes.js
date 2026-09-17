'use strict';

const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { validar } = require('../middleware/validate');
const { autenticar } = require('../middleware/auth');
const esquemas = require('../schemas');
const reporteService = require('../services/reporte.service');

const router = express.Router();

router.use(autenticar);

// GET /api/reportes/movimientos — reporte por período, categoría y tipo
router.get(
  '/movimientos',
  validar(esquemas.filtroReportes, 'query'),
  asyncHandler(async (req, res) => {
    const { desde, hasta, idCategoria, tipo } = req.datosQuery;
    const reporte = await reporteService.movimientosPorPeriodo({
      desde: desde ?? null,
      hasta: hasta ?? null,
      idCategoria: idCategoria ?? null,
      tipo: tipo ?? null,
    });
    res.json({ ok: true, datos: reporte });
  })
);

// GET /api/reportes/inventario — inventario valorizado por categoría
router.get(
  '/inventario',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, datos: await reporteService.inventarioPorCategoria() });
  })
);

// GET /api/reportes/serie — entradas y salidas de los últimos días
router.get(
  '/serie',
  asyncHandler(async (req, res) => {
    const dias = Math.min(Math.max(Number(req.query.dias) || 14, 1), 90);
    res.json({ ok: true, datos: await reporteService.movimientosPorDia(dias) });
  })
);

module.exports = router;

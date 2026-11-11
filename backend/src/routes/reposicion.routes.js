'use strict';

const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { validar } = require('../middleware/validate');
const { autenticar, autorizar } = require('../middleware/auth');
const esquemas = require('../schemas');
const reposicionService = require('../services/reposicion.service');

const router = express.Router();

// PC1 - todas las rutas del módulo exigen sesión activa.
router.use(autenticar);

/**
 * GET /api/reposicion/sugerencias — cantidad sugerida de compra de cada
 * producto activo, agrupada por proveedor. Query opcional: idProveedor, ventana
 * (14 a 90 días) y nivelServicio (0,90, 0,95, 0,97, 0,98 o 0,99).
 */
router.get(
  '/sugerencias',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.filtroSugerencias, 'query'),
  asyncHandler(async (req, res) => {
    const { idProveedor, ventana, nivelServicio } = req.datosQuery;
    const datos = await reposicionService.sugerencias({
      idProveedor: idProveedor ?? null,
      ventanaDias: ventana,
      nivelServicio,
    });
    res.json({ ok: true, datos });
  })
);

module.exports = router;

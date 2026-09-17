'use strict';

const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { validar } = require('../middleware/validate');
const { autenticar } = require('../middleware/auth');
const esquemas = require('../schemas');
const alertaService = require('../services/alerta.service');

const router = express.Router();

router.use(autenticar);

// GET /api/alertas?estado=ACTIVA|RESUELTA
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const estado = req.query.estado === 'TODAS' ? null : req.query.estado || 'ACTIVA';
    const alertas = await alertaService.listar({ estado });
    res.json({ ok: true, total: alertas.length, datos: alertas });
  })
);

// GET /api/alertas/criticos — productos en o bajo su stock mínimo
router.get(
  '/criticos',
  asyncHandler(async (_req, res) => {
    const productos = await alertaService.productosCriticos();
    res.json({ ok: true, total: productos.length, datos: productos });
  })
);

// PATCH /api/alertas/:id/resolver — cierre manual de una alerta
router.patch(
  '/:id/resolver',
  validar(esquemas.idParam, 'params'),
  asyncHandler(async (req, res) => {
    res.json({ ok: true, datos: await alertaService.resolver(req.params.id) });
  })
);

module.exports = router;

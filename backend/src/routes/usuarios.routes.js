'use strict';

const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { validar } = require('../middleware/validate');
const { autenticar, autorizar } = require('../middleware/auth');
const esquemas = require('../schemas');
const usuarioService = require('../services/usuario.service');
const auditoriaService = require('../services/auditoria.service');

const router = express.Router();

// PC2 - el módulo completo queda restringido al rol administrador.
router.use(autenticar, autorizar('ADMINISTRADOR'));

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, datos: await usuarioService.listar() });
  })
);

router.post(
  '/',
  validar(esquemas.crearUsuario),
  asyncHandler(async (req, res) => {
    const usuario = await usuarioService.crear(req.body, req.usuario);
    res.status(201).json({ ok: true, datos: usuario });
  })
);

router.put(
  '/:id',
  validar(esquemas.idParam, 'params'),
  validar(esquemas.actualizarUsuario),
  asyncHandler(async (req, res) => {
    const usuario = await usuarioService.actualizar(req.params.id, req.body, req.usuario);
    res.json({ ok: true, datos: usuario });
  })
);

router.delete(
  '/:id',
  validar(esquemas.idParam, 'params'),
  asyncHandler(async (req, res) => {
    res.json({ ok: true, datos: await usuarioService.desactivar(req.params.id, req.usuario) });
  })
);

// GET /api/usuarios/auditoria/bitacora — evidencias de accesos y operaciones
router.get(
  '/auditoria/bitacora',
  asyncHandler(async (req, res) => {
    const registros = await auditoriaService.listar({
      limite: Math.min(Number(req.query.limite) || 100, 500),
      evento: req.query.evento || null,
    });
    res.json({ ok: true, total: registros.length, datos: registros });
  })
);

module.exports = router;

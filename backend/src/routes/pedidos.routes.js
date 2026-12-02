'use strict';

const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { validar } = require('../middleware/validate');
const { autenticar, autorizar } = require('../middleware/auth');
const esquemas = require('../schemas');
const pedidoService = require('../services/pedido.service');

const router = express.Router();

// PC1 - todas las rutas del módulo exigen sesión activa.
router.use(autenticar);

// GET /api/pedidos-compra?estado=PENDIENTE|RECIBIDO|CANCELADO|TODOS — ambos roles
router.get(
  '/',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.filtroPedidos, 'query'),
  asyncHandler(async (req, res) => {
    const pedidos = await pedidoService.listar({ estado: req.datosQuery.estado });
    res.json({ ok: true, total: pedidos.length, datos: pedidos });
  })
);

// Crear, recibir y cancelar: los mismos roles que registran movimientos.

// POST /api/pedidos-compra — pedido pendiente con las cantidades confirmadas
router.post(
  '/',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.crearPedido),
  asyncHandler(async (req, res) => {
    const pedido = await pedidoService.crear(req.body, req.usuario);
    res.status(201).json({ ok: true, datos: pedido });
  })
);

// POST /api/pedidos-compra/:id/recibir — registra las entradas (PC4 a PC6)
router.post(
  '/:id/recibir',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.idParam, 'params'),
  validar(esquemas.recibirPedido),
  asyncHandler(async (req, res) => {
    const resultado = await pedidoService.recibir(req.params.id, req.body, req.usuario);
    res.json({ ok: true, datos: resultado });
  })
);

// POST /api/pedidos-compra/:id/cancelar
router.post(
  '/:id/cancelar',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.idParam, 'params'),
  asyncHandler(async (req, res) => {
    const pedido = await pedidoService.cancelar(req.params.id, req.usuario);
    res.json({ ok: true, datos: pedido });
  })
);

module.exports = router;

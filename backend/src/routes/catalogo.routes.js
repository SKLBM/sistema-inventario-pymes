'use strict';

const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { validar } = require('../middleware/validate');
const { autenticar, autorizar } = require('../middleware/auth');
const esquemas = require('../schemas');
const catalogoService = require('../services/catalogo.service');

const categorias = express.Router();
const proveedores = express.Router();

categorias.use(autenticar);
proveedores.use(autenticar);

categorias.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, datos: await catalogoService.listarCategorias() });
  })
);

categorias.post(
  '/',
  autorizar('ADMINISTRADOR'),
  validar(esquemas.crearCategoria),
  asyncHandler(async (req, res) => {
    res.status(201).json({ ok: true, datos: await catalogoService.crearCategoria(req.body) });
  })
);

proveedores.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, datos: await catalogoService.listarProveedores() });
  })
);

proveedores.post(
  '/',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.crearProveedor),
  asyncHandler(async (req, res) => {
    res.status(201).json({ ok: true, datos: await catalogoService.crearProveedor(req.body) });
  })
);

module.exports = { categorias, proveedores };

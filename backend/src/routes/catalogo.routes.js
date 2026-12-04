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

// PUT /api/proveedores/:id — edición de datos y parámetros de reposición (R y L)
proveedores.put(
  '/:id',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.idParam, 'params'),
  validar(esquemas.actualizarProveedor),
  asyncHandler(async (req, res) => {
    const proveedor = await catalogoService.actualizarProveedor(
      req.params.id,
      req.body,
      req.usuario
    );
    res.json({ ok: true, datos: proveedor });
  })
);

// DELETE /api/proveedores/:id — baja lógica, solo administrador (PC2)
proveedores.delete(
  '/:id',
  autorizar('ADMINISTRADOR'),
  validar(esquemas.idParam, 'params'),
  asyncHandler(async (req, res) => {
    const resultado = await catalogoService.desactivarProveedor(req.params.id, req.usuario);
    res.json({ ok: true, datos: resultado });
  })
);

module.exports = { categorias, proveedores };

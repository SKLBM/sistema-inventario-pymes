'use strict';

const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { validar } = require('../middleware/validate');
const { autenticar, autorizar } = require('../middleware/auth');
const esquemas = require('../schemas');
const productoService = require('../services/producto.service');

const router = express.Router();

// PC1 - todas las rutas del módulo exigen sesión activa.
router.use(autenticar);

// GET /api/productos — catálogo con búsqueda y filtros
router.get(
  '/',
  validar(esquemas.filtroProductos, 'query'),
  asyncHandler(async (req, res) => {
    const { buscar, idCategoria, soloAlertas } = req.datosQuery;
    const productos = await productoService.listar({
      buscar: buscar ?? null,
      idCategoria: idCategoria ?? null,
      soloAlertas: soloAlertas ?? false,
    });
    res.json({ ok: true, total: productos.length, datos: productos });
  })
);

// GET /api/productos/resumen — indicadores del dashboard
router.get(
  '/resumen',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, datos: await productoService.resumen() });
  })
);

// GET /api/productos/:id
router.get(
  '/:id',
  validar(esquemas.idParam, 'params'),
  asyncHandler(async (req, res) => {
    res.json({ ok: true, datos: await productoService.obtenerPorId(req.params.id) });
  })
);

// POST /api/productos — alta de producto (ambos roles)
router.post(
  '/',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.crearProducto),
  asyncHandler(async (req, res) => {
    const producto = await productoService.crear(req.body);
    res.status(201).json({ ok: true, datos: producto });
  })
);

// PUT /api/productos/:id — edición del catálogo (también aplica el mínimo sugerido)
router.put(
  '/:id',
  autorizar('ADMINISTRADOR', 'ENCARGADO'),
  validar(esquemas.idParam, 'params'),
  validar(esquemas.actualizarProducto),
  asyncHandler(async (req, res) => {
    const producto = await productoService.actualizar(req.params.id, req.body, req.usuario);
    res.json({ ok: true, datos: producto });
  })
);

// DELETE /api/productos/:id — baja lógica, solo administrador (PC2)
router.delete(
  '/:id',
  autorizar('ADMINISTRADOR'),
  validar(esquemas.idParam, 'params'),
  asyncHandler(async (req, res) => {
    res.json({ ok: true, datos: await productoService.desactivar(req.params.id, req.usuario) });
  })
);

module.exports = router;

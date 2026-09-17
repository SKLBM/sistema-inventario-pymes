'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const asyncHandler = require('../utils/asyncHandler');
const { validar } = require('../middleware/validate');
const { autenticar } = require('../middleware/auth');
const esquemas = require('../schemas');
const authService = require('../services/auth.service');

const router = express.Router();

/**
 * PC1 - limitador de peticiones por IP como primera barrera ante ataques de
 * fuerza bruta. El control por correo, con registro en bitácora, vive en el
 * servicio de autenticación.
 */
const limitadorLogin = rateLimit({
  windowMs: env.login.ventanaMinutos * 60 * 1000,
  limit: env.login.maxIntentos * 4,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.nodeEnv === 'test',
  message: {
    ok: false,
    error: { codigo: 'PC1_RATE_LIMIT', mensaje: 'Demasiadas solicitudes. Intente más tarde.' },
  },
});

// POST /api/auth/login — inicio de sesión
router.post(
  '/login',
  limitadorLogin,
  validar(esquemas.login),
  asyncHandler(async (req, res) => {
    const resultado = await authService.login({
      email: req.body.email,
      password: req.body.password,
      ip: req.ip,
    });
    res.json({ ok: true, datos: resultado });
  })
);

// GET /api/auth/perfil — datos del usuario autenticado (verificación del token)
router.get(
  '/perfil',
  autenticar,
  asyncHandler(async (req, res) => {
    res.json({ ok: true, datos: req.usuario });
  })
);

module.exports = router;

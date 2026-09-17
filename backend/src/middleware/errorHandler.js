'use strict';

const AppError = require('../utils/AppError');
const env = require('../config/env');

/** Ruta no encontrada. */
function noEncontrado(req, _res, next) {
  next(new AppError(`Recurso no encontrado: ${req.method} ${req.originalUrl}`, 404, 'NO_ENCONTRADO'));
}

/**
 * Manejo centralizado de errores.
 *
 * Devuelve siempre una respuesta JSON uniforme y nunca expone la traza de la
 * excepción al cliente (OWASP A10 - Mishandling of Exceptional Conditions).
 */
// eslint-disable-next-line no-unused-vars
function manejadorErrores(error, req, res, _next) {
  const esOperacional = error instanceof AppError;
  const statusCode = esOperacional ? error.statusCode : 500;

  if (!esOperacional) {
    // eslint-disable-next-line no-console
    console.error('[error]', error.stack || error.message);
  }

  const cuerpo = {
    ok: false,
    error: {
      codigo: error.codigo || (esOperacional ? 'ERROR' : 'ERROR_INTERNO'),
      mensaje: esOperacional ? error.message : 'Ocurrió un error interno en el servidor.',
    },
  };

  if (error.detalles) {
    cuerpo.error.detalles = error.detalles;
  }

  if (!esOperacional && env.nodeEnv === 'development') {
    cuerpo.error.debug = error.message;
  }

  res.status(statusCode).json(cuerpo);
}

module.exports = { noEncontrado, manejadorErrores };

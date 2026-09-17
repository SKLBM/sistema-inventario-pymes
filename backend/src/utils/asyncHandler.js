'use strict';

/**
 * Envuelve un controlador asíncrono para que cualquier promesa rechazada llegue
 * al manejador central de errores sin necesidad de try/catch en cada ruta.
 */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = asyncHandler;

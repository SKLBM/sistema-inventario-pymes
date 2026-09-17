'use strict';

/**
 * Error de aplicación con código HTTP asociado.
 * Permite distinguir los errores previstos por las reglas de negocio de los
 * fallos inesperados, que el manejador central trata de forma distinta
 * (OWASP A10 - Mishandling of Exceptional Conditions).
 */
class AppError extends Error {
  constructor(mensaje, statusCode = 400, codigo = null, detalles = null) {
    super(mensaje);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.codigo = codigo;
    this.detalles = detalles;
    this.esOperacional = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = AppError;

'use strict';

const AppError = require('../utils/AppError');

/**
 * PC3 - Validación de datos de entrada.
 *
 * Valida el cuerpo, los parámetros de ruta o la query string contra un esquema
 * Zod antes de que la solicitud alcance la capa de negocio. Ante datos
 * inválidos devuelve un error 422 con el detalle por campo, sin tocar la base
 * de datos (OWASP A05 - Injection).
 *
 * @param {import('zod').ZodSchema} esquema
 * @param {'body'|'params'|'query'} origen
 */
function validar(esquema, origen = 'body') {
  return (req, _res, next) => {
    const resultado = esquema.safeParse(req[origen]);

    if (!resultado.success) {
      const detalles = resultado.error.issues.map((issue) => ({
        campo: issue.path.join('.') || '(raíz)',
        mensaje: issue.message,
      }));
      return next(
        new AppError('Los datos enviados no son válidos.', 422, 'PC3_VALIDACION', detalles)
      );
    }

    // Se reemplaza el origen por el valor ya parseado y normalizado por Zod,
    // de modo que la capa de negocio trabaje siempre con tipos correctos.
    if (origen === 'query') {
      req.datosQuery = resultado.data;
    } else {
      req[origen] = resultado.data;
    }
    return next();
  };
}

module.exports = { validar };

'use strict';

const jwt = require('jsonwebtoken');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const auditoria = require('../services/auditoria.service');

/**
 * PC1 - Autenticación y sesión.
 *
 * Verifica que la solicitud incluya un token JWT válido y vigente. Ante un
 * token ausente, alterado o expirado, rechaza el acceso con 401 sin llegar a
 * la capa de negocio.
 */
function autenticar(req, _res, next) {
  const cabecera = req.headers.authorization || '';
  const [esquema, token] = cabecera.split(' ');

  if (esquema !== 'Bearer' || !token) {
    return next(new AppError('Token de sesión no proporcionado.', 401, 'PC1_SIN_TOKEN'));
  }

  try {
    const payload = jwt.verify(token, env.jwt.secret);
    req.usuario = {
      id: payload.sub,
      nombre: payload.nombre,
      email: payload.email,
      rol: payload.rol,
    };
    return next();
  } catch (error) {
    const codigo = error.name === 'TokenExpiredError' ? 'PC1_TOKEN_EXPIRADO' : 'PC1_TOKEN_INVALIDO';
    const mensaje =
      error.name === 'TokenExpiredError'
        ? 'La sesión ha expirado. Vuelva a iniciar sesión.'
        : 'Token de sesión inválido.';
    return next(new AppError(mensaje, 401, codigo));
  }
}

/**
 * PC2 - Autorización por rol.
 *
 * Comprueba que el rol del usuario autenticado permita ejecutar la operación
 * solicitada. Ante una operación fuera de su rol, la bloquea con 403 y deja
 * registrado el intento en la bitácora (OWASP A01 - Broken Access Control).
 *
 * @param {...string} rolesPermitidos
 */
function autorizar(...rolesPermitidos) {
  return (req, _res, next) => {
    if (!req.usuario) {
      return next(new AppError('Solicitud no autenticada.', 401, 'PC2_SIN_SESION'));
    }

    if (!rolesPermitidos.includes(req.usuario.rol)) {
      auditoria.registrar({
        idUsuario: req.usuario.id,
        evento: 'AUTORIZACION',
        resultado: 'DENEGADO',
        detalle: `Rol ${req.usuario.rol} intentó ${req.method} ${req.originalUrl}`,
        ip: req.ip,
      });
      return next(
        new AppError('No tiene permisos para ejecutar esta operación.', 403, 'PC2_ROL_INSUFICIENTE')
      );
    }

    return next();
  };
}

module.exports = { autenticar, autorizar };

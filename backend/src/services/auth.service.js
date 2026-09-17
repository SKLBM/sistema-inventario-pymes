'use strict';

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../config/db');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const auditoria = require('./auditoria.service');

const RONDAS_BCRYPT = 10;

/** Genera el hash de una contraseña (OWASP A04 - Cryptographic Failures). */
function hashearPassword(password) {
  return bcrypt.hash(password, RONDAS_BCRYPT);
}

/**
 * Autentica a un usuario y emite su token JWT.
 *
 * PC1 - Autenticación: valida las credenciales contra el hash almacenado,
 * aplica un límite de intentos fallidos por ventana de tiempo y registra en la
 * bitácora tanto los accesos exitosos como los fallidos.
 */
async function login({ email, password, ip = null }) {
  const fallidos = await auditoria.contarLoginsFallidos(email, env.login.ventanaMinutos);
  if (fallidos >= env.login.maxIntentos) {
    await auditoria.registrar({
      emailIntento: email,
      evento: 'LOGIN',
      resultado: 'DENEGADO',
      detalle: `Bloqueo temporal por ${fallidos} intentos fallidos`,
      ip,
    });
    throw new AppError(
      `Demasiados intentos fallidos. Espere ${env.login.ventanaMinutos} minutos antes de volver a intentarlo.`,
      429,
      'PC1_BLOQUEO_TEMPORAL'
    );
  }

  const { rows } = await query(
    `SELECT id_usuario, nombre, email, password_hash, rol, activo
       FROM usuario
      WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
  const usuario = rows[0];

  // Se compara siempre contra un hash —aunque el usuario no exista— para no
  // revelar por tiempo de respuesta qué correos están registrados.
  const hashComparacion = usuario ? usuario.password_hash : '$2b$10$invalidoinvalidoinvalidoinva';
  const passwordCorrecta = await bcrypt.compare(password, hashComparacion);

  if (!usuario || !passwordCorrecta) {
    await auditoria.registrar({
      idUsuario: usuario ? usuario.id_usuario : null,
      emailIntento: email,
      evento: 'LOGIN',
      resultado: 'FALLIDO',
      detalle: usuario ? 'Contraseña incorrecta' : 'Correo no registrado',
      ip,
    });
    throw new AppError('Correo o contraseña incorrectos.', 401, 'PC1_CREDENCIALES');
  }

  if (!usuario.activo) {
    await auditoria.registrar({
      idUsuario: usuario.id_usuario,
      emailIntento: email,
      evento: 'LOGIN',
      resultado: 'DENEGADO',
      detalle: 'Cuenta desactivada',
      ip,
    });
    throw new AppError('La cuenta se encuentra desactivada.', 403, 'PC1_CUENTA_INACTIVA');
  }

  const token = jwt.sign(
    {
      sub: usuario.id_usuario,
      nombre: usuario.nombre,
      email: usuario.email,
      rol: usuario.rol,
    },
    env.jwt.secret,
    { expiresIn: env.jwt.expiresIn }
  );

  await auditoria.registrar({
    idUsuario: usuario.id_usuario,
    emailIntento: email,
    evento: 'LOGIN',
    resultado: 'EXITOSO',
    ip,
  });

  return {
    token,
    expiraEn: env.jwt.expiresIn,
    usuario: {
      id: usuario.id_usuario,
      nombre: usuario.nombre,
      email: usuario.email,
      rol: usuario.rol,
    },
  };
}

module.exports = { login, hashearPassword };

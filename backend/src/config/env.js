'use strict';

require('dotenv').config();

/**
 * Configuración centralizada del backend.
 * Las variables sensibles se cargan desde el archivo .env, que no se versiona
 * (sección 5.4 del portafolio: separación de configuraciones locales y de
 * producción; OWASP A02 - Security Misconfiguration).
 */
const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    database: process.env.DB_NAME || 'inventario',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  },

  jwt: {
    secret: process.env.JWT_SECRET || 'cambiar-esta-clave-en-produccion',
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  },

  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',

  // PC1 - límite de intentos de inicio de sesión (OWASP A07)
  login: {
    maxIntentos: Number(process.env.LOGIN_MAX_INTENTOS || 5),
    ventanaMinutos: Number(process.env.LOGIN_VENTANA_MINUTOS || 15),
  },
};

if (env.nodeEnv === 'production' && env.jwt.secret === 'cambiar-esta-clave-en-produccion') {
  throw new Error('JWT_SECRET debe definirse explícitamente en producción.');
}

module.exports = env;

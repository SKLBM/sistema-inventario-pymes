'use strict';

/**
 * Variables de entorno de la suite de pruebas.
 * Se ejecuta antes de cargar cualquier módulo de la aplicación, de modo que las
 * pruebas trabajen siempre contra la base de datos de test y nunca contra la de
 * desarrollo o producción.
 */
process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.TEST_DB_NAME || 'inventario_test';
process.env.JWT_SECRET = 'clave-de-pruebas';
process.env.JWT_EXPIRES_IN = '1h';

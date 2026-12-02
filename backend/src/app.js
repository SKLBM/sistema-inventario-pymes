'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const env = require('./config/env');
const { noEncontrado, manejadorErrores } = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth.routes');
const productosRoutes = require('./routes/productos.routes');
const movimientosRoutes = require('./routes/movimientos.routes');
const alertasRoutes = require('./routes/alertas.routes');
const reportesRoutes = require('./routes/reportes.routes');
const usuariosRoutes = require('./routes/usuarios.routes');
const reposicionRoutes = require('./routes/reposicion.routes');
const pedidosRoutes = require('./routes/pedidos.routes');
const { categorias, proveedores } = require('./routes/catalogo.routes');

const app = express();

// Cabeceras de seguridad y CORS restringido al origen del frontend
// (OWASP A02 - Security Misconfiguration).
app.use(helmet());
app.use(cors({ origin: env.corsOrigin, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.set('trust proxy', 1);

if (env.nodeEnv !== 'test') {
  app.use(morgan('dev'));
}

app.get('/api/salud', (_req, res) => {
  res.json({ ok: true, servicio: 'inventario-pymes-api', entorno: env.nodeEnv, hora: new Date() });
});

app.use('/api/auth', authRoutes);
app.use('/api/productos', productosRoutes);
app.use('/api/movimientos', movimientosRoutes);
app.use('/api/alertas', alertasRoutes);
app.use('/api/categorias', categorias);
app.use('/api/proveedores', proveedores);
app.use('/api/reportes', reportesRoutes);
app.use('/api/usuarios', usuariosRoutes);
app.use('/api/reposicion', reposicionRoutes);
app.use('/api/pedidos-compra', pedidosRoutes);

app.use(noEncontrado);
app.use(manejadorErrores);

module.exports = app;

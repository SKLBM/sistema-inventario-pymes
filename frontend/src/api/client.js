/**
 * Cliente HTTP de la API.
 *
 * Adjunta automáticamente el token JWT a cada solicitud y traduce las
 * respuestas de error del backend a excepciones con su código de control
 * (PC1, PC2, PC3, PC4...), de modo que las vistas puedan reaccionar a cada
 * caso con un mensaje claro para el usuario.
 */

const BASE_URL = import.meta.env.VITE_API_URL || '/api';
const CLAVE_TOKEN = 'inventario.token';
const CLAVE_USUARIO = 'inventario.usuario';

export class ApiError extends Error {
  constructor(mensaje, { codigo = null, status = 0, detalles = null } = {}) {
    super(mensaje);
    this.name = 'ApiError';
    this.codigo = codigo;
    this.status = status;
    this.detalles = detalles;
  }
}

export const sesion = {
  leerToken() {
    try {
      return localStorage.getItem(CLAVE_TOKEN);
    } catch {
      return null;
    }
  },
  leerUsuario() {
    try {
      const crudo = localStorage.getItem(CLAVE_USUARIO);
      return crudo ? JSON.parse(crudo) : null;
    } catch {
      return null;
    }
  },
  guardar(token, usuario) {
    try {
      localStorage.setItem(CLAVE_TOKEN, token);
      localStorage.setItem(CLAVE_USUARIO, JSON.stringify(usuario));
    } catch {
      /* El almacenamiento puede no estar disponible; la sesión vive en memoria. */
    }
  },
  limpiar() {
    try {
      localStorage.removeItem(CLAVE_TOKEN);
      localStorage.removeItem(CLAVE_USUARIO);
    } catch {
      /* sin efecto */
    }
  },
};

async function solicitar(ruta, { method = 'GET', body = null, params = null } = {}) {
  const url = new URL(`${BASE_URL}${ruta}`, window.location.origin);
  if (params) {
    Object.entries(params).forEach(([clave, valor]) => {
      if (valor !== null && valor !== undefined && valor !== '') {
        url.searchParams.set(clave, valor);
      }
    });
  }

  const token = sesion.leerToken();
  const cabeceras = { Accept: 'application/json' };
  if (body) cabeceras['Content-Type'] = 'application/json';
  if (token) cabeceras.Authorization = `Bearer ${token}`;

  let respuesta;
  try {
    respuesta = await fetch(url.toString().replace(window.location.origin, ''), {
      method,
      headers: cabeceras,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('No se pudo conectar con el servidor. Verifique que la API esté en ejecución.');
  }

  const datos = await respuesta.json().catch(() => ({}));

  if (!respuesta.ok || datos.ok === false) {
    const error = datos.error || {};
    // La sesión expiró o el token es inválido: se fuerza un nuevo inicio de sesión.
    if (respuesta.status === 401 && sesion.leerToken()) {
      sesion.limpiar();
      window.dispatchEvent(new CustomEvent('sesion-expirada'));
    }
    throw new ApiError(error.mensaje || 'Ocurrió un error inesperado.', {
      codigo: error.codigo,
      status: respuesta.status,
      detalles: error.detalles,
    });
  }

  return datos;
}

export const api = {
  // Autenticación
  login: (email, password) => solicitar('/auth/login', { method: 'POST', body: { email, password } }),
  perfil: () => solicitar('/auth/perfil'),

  // Productos
  listarProductos: (params) => solicitar('/productos', { params }),
  obtenerProducto: (id) => solicitar(`/productos/${id}`),
  crearProducto: (datos) => solicitar('/productos', { method: 'POST', body: datos }),
  actualizarProducto: (id, datos) => solicitar(`/productos/${id}`, { method: 'PUT', body: datos }),
  eliminarProducto: (id) => solicitar(`/productos/${id}`, { method: 'DELETE' }),
  resumen: () => solicitar('/productos/resumen'),

  // Movimientos
  listarMovimientos: (params) => solicitar('/movimientos', { params }),
  registrarMovimiento: (datos) => solicitar('/movimientos', { method: 'POST', body: datos }),

  // Alertas
  listarAlertas: (estado = 'ACTIVA') => solicitar('/alertas', { params: { estado } }),
  productosCriticos: () => solicitar('/alertas/criticos'),
  resolverAlerta: (id) => solicitar(`/alertas/${id}/resolver`, { method: 'PATCH' }),

  // Catálogo auxiliar
  listarCategorias: () => solicitar('/categorias'),
  listarProveedores: () => solicitar('/proveedores'),
  crearProveedor: (datos) => solicitar('/proveedores', { method: 'POST', body: datos }),
  actualizarProveedor: (id, datos) => solicitar(`/proveedores/${id}`, { method: 'PUT', body: datos }),
  desactivarProveedor: (id) => solicitar(`/proveedores/${id}`, { method: 'DELETE' }),

  // Sugerencia de compra y pedidos de compra
  sugerenciasCompra: (params) => solicitar('/reposicion/sugerencias', { params }),
  listarPedidos: (estado = 'PENDIENTE') => solicitar('/pedidos-compra', { params: { estado } }),
  crearPedido: (datos) => solicitar('/pedidos-compra', { method: 'POST', body: datos }),
  recibirPedido: (id, detalles) =>
    solicitar(`/pedidos-compra/${id}/recibir`, { method: 'POST', body: { detalles } }),
  cancelarPedido: (id) => solicitar(`/pedidos-compra/${id}/cancelar`, { method: 'POST' }),

  // Reportes
  reporteMovimientos: (params) => solicitar('/reportes/movimientos', { params }),
  reporteInventario: () => solicitar('/reportes/inventario'),
  serieMovimientos: (dias = 14) => solicitar('/reportes/serie', { params: { dias } }),

  // Usuarios (solo administrador)
  listarUsuarios: () => solicitar('/usuarios'),
  crearUsuario: (datos) => solicitar('/usuarios', { method: 'POST', body: datos }),
  actualizarUsuario: (id, datos) => solicitar(`/usuarios/${id}`, { method: 'PUT', body: datos }),
  desactivarUsuario: (id) => solicitar(`/usuarios/${id}`, { method: 'DELETE' }),
  bitacora: (params) => solicitar('/usuarios/auditoria/bitacora', { params }),
};

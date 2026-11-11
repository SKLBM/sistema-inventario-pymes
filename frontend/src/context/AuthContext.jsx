import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, sesion } from '../api/client.js';

const AuthContext = createContext(null);

/**
 * Estado de sesión de la aplicación.
 * Guarda el token y los datos del usuario autenticado, y expone el rol para que
 * las vistas oculten las opciones que el usuario no puede ejecutar (el control
 * efectivo lo aplica el backend en PC2).
 */
export function AuthProvider({ children }) {
  const [usuario, setUsuario] = useState(() => sesion.leerUsuario());
  const [cargando, setCargando] = useState(Boolean(sesion.leerToken()));

  // Al recargar la página se revalida el token contra el backend.
  useEffect(() => {
    if (!sesion.leerToken()) {
      setCargando(false);
      return;
    }
    api
      .perfil()
      .then(({ datos }) => setUsuario(datos))
      .catch(() => {
        sesion.limpiar();
        setUsuario(null);
      })
      .finally(() => setCargando(false));
  }, []);

  // El cliente HTTP avisa cuando la sesión expira en mitad de una operación.
  useEffect(() => {
    const alExpirar = () => setUsuario(null);
    window.addEventListener('sesion-expirada', alExpirar);
    return () => window.removeEventListener('sesion-expirada', alExpirar);
  }, []);

  const iniciarSesion = useCallback(async (email, password) => {
    const { datos } = await api.login(email, password);
    sesion.guardar(datos.token, datos.usuario);
    setUsuario(datos.usuario);
    return datos.usuario;
  }, []);

  const cerrarSesion = useCallback(() => {
    sesion.limpiar();
    setUsuario(null);
  }, []);

  // Indica si el rol del usuario está entre los indicados, con la misma lista
  // de roles que exige el backend en cada ruta (PC2).
  const puede = useCallback((...roles) => roles.includes(usuario?.rol), [usuario]);

  const valor = useMemo(
    () => ({
      usuario,
      cargando,
      autenticado: Boolean(usuario),
      esAdministrador: usuario?.rol === 'ADMINISTRADOR',
      puede,
      iniciarSesion,
      cerrarSesion,
    }),
    [usuario, cargando, puede, iniciarSesion, cerrarSesion]
  );

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const contexto = useContext(AuthContext);
  if (!contexto) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider.');
  }
  return contexto;
}

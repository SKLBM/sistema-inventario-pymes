import { NavLink, Outlet } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api/client.js';

const enlaces = [
  { a: '/', etiqueta: 'Dashboard', exacto: true },
  { a: '/productos', etiqueta: 'Catálogo de productos' },
  { a: '/proveedores', etiqueta: 'Proveedores' },
  { a: '/entrada', etiqueta: 'Ingresar mercadería' },
  { a: '/salida', etiqueta: 'Retirar mercadería' },
  { a: '/alertas', etiqueta: 'Alertas', insignia: 'alertas' },
  { a: '/sugerencia-compra', etiqueta: 'Sugerencia de compra' },
  { a: '/pedidos-en-camino', etiqueta: 'Pedidos en camino' },
  { a: '/reportes', etiqueta: 'Reportes' },
  { a: '/usuarios', etiqueta: 'Usuarios', soloAdmin: true },
];

export default function Layout() {
  const { usuario, esAdministrador, cerrarSesion } = useAuth();
  const [alertasActivas, setAlertasActivas] = useState(0);
  const [menuAbierto, setMenuAbierto] = useState(false);

  // El contador de alertas se refresca periódicamente y tras cada movimiento.
  useEffect(() => {
    let vigente = true;
    const cargar = () =>
      api
        .resumen()
        .then(({ datos }) => vigente && setAlertasActivas(datos.alertas_activas))
        .catch(() => {});

    cargar();
    const intervalo = setInterval(cargar, 60000);
    window.addEventListener('inventario-actualizado', cargar);
    return () => {
      vigente = false;
      clearInterval(intervalo);
      window.removeEventListener('inventario-actualizado', cargar);
    };
  }, []);

  const visibles = enlaces.filter((e) => !e.soloAdmin || esAdministrador);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="border-b border-slate-200 bg-white lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-slate-900">Gestión de Inventario</p>
            <p className="text-xs text-slate-500">Pequeño comercio minorista</p>
          </div>
          <button
            type="button"
            className="rounded-lg border border-slate-300 px-3 py-1 text-sm lg:hidden"
            onClick={() => setMenuAbierto((v) => !v)}
            aria-expanded={menuAbierto}
          >
            Menú
          </button>
        </div>

        <nav className={`${menuAbierto ? 'block' : 'hidden'} px-3 pb-4 lg:block`}>
          <ul className="space-y-1">
            {visibles.map((enlace) => (
              <li key={enlace.a}>
                <NavLink
                  to={enlace.a}
                  end={enlace.exacto}
                  onClick={() => setMenuAbierto(false)}
                  className={({ isActive }) =>
                    `flex items-center justify-between rounded-lg px-3 py-2 text-sm transition ${
                      isActive
                        ? 'bg-blue-50 font-medium text-blue-700'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`
                  }
                >
                  <span>{enlace.etiqueta}</span>
                  {enlace.insignia === 'alertas' && alertasActivas > 0 && (
                    <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">
                      {alertasActivas}
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="hidden border-t border-slate-100 px-5 py-4 lg:block">
          <p className="text-sm font-medium text-slate-700">{usuario?.nombre}</p>
          <p className="text-xs text-slate-500">
            {usuario?.rol === 'ADMINISTRADOR' ? 'Administrador' : 'Encargado de inventario'}
          </p>
          <button
            type="button"
            onClick={cerrarSesion}
            className="mt-3 text-xs font-medium text-blue-600 hover:text-blue-800"
          >
            Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="flex-1 p-5 lg:p-8">
        <div className="mx-auto w-full max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

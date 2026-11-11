import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Productos from './pages/Productos.jsx';
import Movimiento from './pages/Movimiento.jsx';
import Alertas from './pages/Alertas.jsx';
import Reportes from './pages/Reportes.jsx';
import Usuarios from './pages/Usuarios.jsx';
import Proveedores from './pages/Proveedores.jsx';
import SugerenciaCompra from './pages/SugerenciaCompra.jsx';
import PedidosCompra from './pages/PedidosCompra.jsx';
import { Cargando } from './components/ui.jsx';

/** Protege las rutas privadas; el control efectivo lo aplica el backend (PC1/PC2). */
function RutaPrivada({ children, soloAdmin = false }) {
  const { autenticado, esAdministrador, cargando } = useAuth();

  if (cargando) return <Cargando mensaje="Verificando sesión..." />;
  if (!autenticado) return <Navigate to="/login" replace />;
  if (soloAdmin && !esAdministrador) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const { autenticado, cargando } = useAuth();

  if (cargando) return <Cargando mensaje="Verificando sesión..." />;

  return (
    <Routes>
      <Route path="/login" element={autenticado ? <Navigate to="/" replace /> : <Login />} />

      <Route
        element={
          <RutaPrivada>
            <Layout />
          </RutaPrivada>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="productos" element={<Productos />} />
        <Route path="proveedores" element={<Proveedores />} />
        <Route path="entrada" element={<Movimiento tipo="ENTRADA" />} />
        <Route path="salida" element={<Movimiento tipo="SALIDA" />} />
        <Route path="alertas" element={<Alertas />} />
        <Route path="sugerencia-compra" element={<SugerenciaCompra />} />
        <Route path="pedidos-en-camino" element={<PedidosCompra />} />
        <Route path="reportes" element={<Reportes />} />
        <Route
          path="usuarios"
          element={
            <RutaPrivada soloAdmin>
              <Usuarios />
            </RutaPrivada>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

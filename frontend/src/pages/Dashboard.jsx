import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client.js';
import {
  Aviso,
  Cargando,
  Etiqueta,
  Indicador,
  Tarjeta,
  Vacio,
  clp,
  fechaHora,
} from '../components/ui.jsx';

/**
 * Vista Dashboard (sección 5.5 y wireframe de la Figura 2 del portafolio).
 * Concentra los indicadores resumidos, los productos bajo el stock mínimo y los
 * movimientos más recientes.
 */
export default function Dashboard() {
  const [resumen, setResumen] = useState(null);
  const [criticos, setCriticos] = useState([]);
  const [movimientos, setMovimientos] = useState([]);
  const [serie, setSerie] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    Promise.all([
      api.resumen(),
      api.productosCriticos(),
      api.listarMovimientos({ limite: 8 }),
      api.serieMovimientos(10),
    ])
      .then(([r, c, m, s]) => {
        setResumen(r.datos);
        setCriticos(c.datos);
        setMovimientos(m.datos);
        setSerie(
          s.datos.map((fila) => ({
            fecha: new Date(fila.fecha).toLocaleDateString('es-CL', {
              day: '2-digit',
              month: '2-digit',
            }),
            Entradas: fila.entradas,
            Salidas: fila.salidas,
          }))
        );
      })
      .catch((fallo) => setError(fallo.message));
  }, []);

  if (error) return <Aviso tipo="error">{error}</Aviso>;
  if (!resumen) return <Cargando />;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold text-slate-900">Dashboard</h1>
        <p className="text-sm text-slate-500">Estado del inventario en tiempo real</p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador etiqueta="Total de productos" valor={resumen.total_productos} />
        <Indicador
          etiqueta="Stock crítico"
          valor={resumen.productos_criticos}
          detalle="En o bajo el mínimo"
          tono={resumen.productos_criticos > 0 ? 'critico' : 'exito'}
        />
        <Indicador etiqueta="Movimientos de hoy" valor={resumen.movimientos_hoy} />
        <Indicador
          etiqueta="Alertas activas"
          valor={resumen.alertas_activas}
          tono={resumen.alertas_activas > 0 ? 'alerta' : 'exito'}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Tarjeta titulo="Entradas y salidas de los últimos 10 días" className="lg:col-span-2">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={serie} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="fecha" tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Entradas" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Salidas" fill="#e11d48" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Valor del inventario al costo: <strong>{clp(resumen.valor_inventario)}</strong>
          </p>
        </Tarjeta>

        <Tarjeta
          titulo="Productos bajo el stock mínimo"
          accion={
            <Link to="/alertas" className="text-xs font-medium text-blue-600 hover:text-blue-800">
              Ver alertas
            </Link>
          }
        >
          {criticos.length === 0 ? (
            <Vacio mensaje="No hay productos bajo el mínimo." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {criticos.slice(0, 7).map((p) => (
                <li key={p.id_producto} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{p.nombre}</p>
                    <p className="text-xs text-slate-500">{p.sku}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-red-600">
                      {p.stock_actual}
                    </p>
                    <p className="text-xs text-slate-500">mín. {p.stock_minimo}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>

      <Tarjeta
        titulo="Movimientos recientes"
        accion={
          <Link to="/reportes" className="text-xs font-medium text-blue-600 hover:text-blue-800">
            Ver reportes
          </Link>
        }
      >
        {movimientos.length === 0 ? (
          <Vacio mensaje="Aún no se registran movimientos." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4 font-medium">Fecha</th>
                  <th className="py-2 pr-4 font-medium">Producto</th>
                  <th className="py-2 pr-4 font-medium">Tipo</th>
                  <th className="py-2 pr-4 text-right font-medium">Cantidad</th>
                  <th className="py-2 pr-4 text-right font-medium">Stock</th>
                  <th className="py-2 font-medium">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movimientos.map((m) => (
                  <tr key={m.id_movimiento}>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-slate-500">
                      {fechaHora(m.fecha)}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="font-medium text-slate-800">{m.producto}</span>
                      <span className="ml-2 text-xs text-slate-400">{m.sku}</span>
                    </td>
                    <td className="py-2.5 pr-4">
                      <Etiqueta tono={m.tipo === 'ENTRADA' ? 'entrada' : 'salida'}>
                        {m.tipo === 'ENTRADA' ? 'Entrada' : 'Salida'}
                      </Etiqueta>
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">
                      {m.tipo === 'ENTRADA' ? '+' : '−'}
                      {m.cantidad}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums text-slate-600">
                      {m.stock_resultante}
                    </td>
                    <td className="py-2.5 text-slate-500">{m.usuario}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>
    </div>
  );
}

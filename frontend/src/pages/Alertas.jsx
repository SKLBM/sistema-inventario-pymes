import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import {
  Aviso,
  Boton,
  Cargando,
  Etiqueta,
  Tarjeta,
  Vacio,
  claseBoton,
  fechaHora,
} from '../components/ui.jsx';

/**
 * Vista Alertas (sección 5.5 del portafolio).
 * Lista los productos bajo el stock mínimo con acceso directo al registro de
 * entrada. Las alertas las abre y las cierra el punto de control PC5 cuando
 * cambia el stock o el mínimo del producto; no se cierran a mano, porque
 * ocultarían un faltante que sigue existiendo.
 */
export default function Alertas() {
  const [estado, setEstado] = useState('ACTIVA');
  const [alertas, setAlertas] = useState(null);
  const [error, setError] = useState(null);

  const cargar = useCallback(() => {
    setAlertas(null);
    api
      .listarAlertas(estado)
      .then(({ datos }) => setAlertas(datos))
      .catch((fallo) => setError(fallo.message));
  }, [estado]);

  useEffect(cargar, [cargar]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Alertas de stock mínimo</h1>
          <p className="text-sm text-slate-500">
            Se abren cuando un producto llega a su mínimo y se resuelven solas al reponerlo.
          </p>
        </div>
        <div className="flex gap-2">
          {[
            ['ACTIVA', 'Activas'],
            ['RESUELTA', 'Resueltas'],
            ['TODAS', 'Todas'],
          ].map(([valor, etiqueta]) => (
            <Boton
              key={valor}
              variante={estado === valor ? 'primario' : 'secundario'}
              onClick={() => setEstado(valor)}
            >
              {etiqueta}
            </Boton>
          ))}
        </div>
      </header>

      {error && <Aviso tipo="error" onCerrar={() => setError(null)}>{error}</Aviso>}

      <Tarjeta>
        {!alertas ? (
          <Cargando />
        ) : alertas.length === 0 ? (
          <Vacio
            mensaje={
              estado === 'ACTIVA'
                ? 'No hay alertas activas. Todo el inventario está sobre su stock mínimo.'
                : 'No hay alertas en este estado.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4 font-medium">Producto</th>
                  <th className="py-2 pr-4 font-medium">Categoría</th>
                  <th className="py-2 pr-4 text-right font-medium">Stock actual</th>
                  <th className="py-2 pr-4 text-right font-medium">Mínimo</th>
                  <th className="py-2 pr-4 font-medium">Generada</th>
                  <th className="py-2 pr-4 font-medium">Estado</th>
                  <th className="py-2 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {alertas.map((a) => (
                  <tr key={a.id_alerta} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-slate-800">{a.producto}</p>
                      <p className="font-mono text-xs text-slate-400">{a.sku}</p>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-500">{a.categoria || '—'}</td>
                    <td className="py-2.5 pr-4 text-right font-semibold tabular-nums text-red-600">
                      {a.stock_actual}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums text-slate-500">
                      {a.stock_minimo}
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-slate-500">
                      {fechaHora(a.generada_en)}
                    </td>
                    <td className="py-2.5 pr-4">
                      <Etiqueta tono={a.estado === 'ACTIVA' ? 'alerta' : 'neutro'}>
                        {a.estado === 'ACTIVA' ? 'Activa' : 'Resuelta'}
                      </Etiqueta>
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <Link to="/entrada" className={claseBoton({ variante: 'secundario', tamano: 'chico' })}>
                        Ingresar mercadería
                      </Link>
                    </td>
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

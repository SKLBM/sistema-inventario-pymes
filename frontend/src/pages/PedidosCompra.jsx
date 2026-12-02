import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Aviso,
  Boton,
  Cargando,
  Entrada,
  Etiqueta,
  Tarjeta,
  Vacio,
  entero,
  fechaHora,
} from '../components/ui.jsx';

const FILTROS = [
  ['PENDIENTE', 'En camino'],
  ['RECIBIDO', 'Recibidos'],
  ['CANCELADO', 'Cancelados'],
  ['TODOS', 'Todos'],
];

const ESTADOS = {
  PENDIENTE: { texto: 'En camino', tono: 'alerta' },
  RECIBIDO: { texto: 'Recibido', tono: 'entrada' },
  CANCELADO: { texto: 'Cancelado', tono: 'neutro' },
};

/**
 * Vista Pedidos en camino.
 *
 * Lista los pedidos de compra pendientes. Al recibir uno se ingresan las
 * cantidades que llegaron y el backend registra una entrada por producto, en
 * una sola transacción. Cancelar un pedido hace que deje de contar como en
 * camino en la sugerencia de compra.
 */
export default function PedidosCompra() {
  const { puede } = useAuth();
  const puedeOperar = puede('ADMINISTRADOR', 'ENCARGADO');

  const [estado, setEstado] = useState('PENDIENTE');
  const [pedidos, setPedidos] = useState(null);
  const [recepcion, setRecepcion] = useState(null);
  const [cancelando, setCancelando] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [mensaje, setMensaje] = useState(null);

  const cargar = useCallback(() => {
    setPedidos(null);
    api
      .listarPedidos(estado)
      .then(({ datos }) => setPedidos(datos))
      .catch((fallo) => setError(fallo.message));
  }, [estado]);

  useEffect(cargar, [cargar]);

  function iniciarRecepcion(pedido) {
    // Las cantidades parten en lo pedido; el usuario corrige lo que no llegó.
    setRecepcion({
      idPedido: pedido.id_pedido,
      cantidades: Object.fromEntries(
        pedido.detalles.map((d) => [d.id_producto, String(d.cantidad_pedida)])
      ),
    });
    setCancelando(null);
    setError(null);
  }

  async function confirmarRecepcion(pedido) {
    setEnviando(true);
    setError(null);
    setMensaje(null);
    try {
      const { datos } = await api.recibirPedido(
        pedido.id_pedido,
        pedido.detalles.map((d) => ({
          idProducto: d.id_producto,
          cantidadRecibida: Number(recepcion.cantidades[d.id_producto]) || 0,
        }))
      );
      const bajoMinimo = datos.entradas.filter((e) => e.alertaGenerada).map((e) => e.producto.nombre);
      setMensaje({
        tipo: bajoMinimo.length > 0 ? 'alerta' : 'exito',
        texto:
          `Pedido #${pedido.id_pedido} recibido: ` +
          (datos.entradas.length === 1
            ? 'se registró 1 ingreso.'
            : `se registraron ${datos.entradas.length} ingresos.`),
        detalle: datos.entradas.map(
          (e) => `${e.producto.nombre}: ${entero(e.stockAnterior)} → ${entero(e.stockResultante)}`
        ),
        alerta:
          bajoMinimo.length > 0 ? `Siguen en o bajo su mínimo: ${bajoMinimo.join(', ')}.` : null,
      });
      setRecepcion(null);
      cargar();
      // Avisa al resto de la aplicación para refrescar el contador de alertas.
      window.dispatchEvent(new CustomEvent('inventario-actualizado'));
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setEnviando(false);
    }
  }

  async function cancelar(pedido) {
    setEnviando(true);
    setError(null);
    setMensaje(null);
    try {
      await api.cancelarPedido(pedido.id_pedido);
      setMensaje({
        tipo: 'exito',
        texto: `Pedido #${pedido.id_pedido} cancelado: ya no cuenta como en camino.`,
        detalle: [],
      });
      setCancelando(null);
      cargar();
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Pedidos en camino</h1>
          <p className="text-sm text-slate-500">
            Pedidos hechos a proveedores. Se crean desde la{' '}
            <Link to="/sugerencia-compra" className="font-medium text-blue-600 hover:text-blue-800">
              sugerencia de compra
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTROS.map(([valor, etiqueta]) => (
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

      {error && (
        <Aviso tipo="error" onCerrar={() => setError(null)}>
          {error}
        </Aviso>
      )}
      {mensaje && (
        <Aviso tipo={mensaje.tipo} onCerrar={() => setMensaje(null)}>
          <p>{mensaje.texto}</p>
          {mensaje.detalle.length > 0 && (
            <ul className="list-inside list-disc">
              {mensaje.detalle.map((linea) => (
                <li key={linea}>{linea}</li>
              ))}
            </ul>
          )}
          {mensaje.alerta && <p className="font-medium">{mensaje.alerta}</p>}
        </Aviso>
      )}

      {!pedidos ? (
        <Cargando />
      ) : pedidos.length === 0 ? (
        <Tarjeta>
          <Vacio
            mensaje={
              estado === 'PENDIENTE'
                ? 'No hay pedidos en camino.'
                : 'No hay pedidos en este estado.'
            }
          />
        </Tarjeta>
      ) : (
        pedidos.map((pedido) => {
          const recibiendo = recepcion?.idPedido === pedido.id_pedido;
          const pendiente = pedido.estado === 'PENDIENTE';
          return (
            <Tarjeta
              key={pedido.id_pedido}
              titulo={`Pedido #${pedido.id_pedido} · ${pedido.proveedor}`}
              accion={
                <Etiqueta tono={ESTADOS[pedido.estado].tono}>{ESTADOS[pedido.estado].texto}</Etiqueta>
              }
            >
              <p className="text-xs text-slate-500">
                Creado el {fechaHora(pedido.creado_en)} por {pedido.usuario}
                {pedido.recibido_en && ` · recibido el ${fechaHora(pedido.recibido_en)}`}
              </p>
              {pedido.observacion && (
                <p className="mt-1 text-sm text-slate-600">{pedido.observacion}</p>
              )}

              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                      <th className="py-2 pr-4 font-medium">Producto</th>
                      <th className="py-2 pr-4 text-right font-medium">Sugerido</th>
                      <th className="py-2 pr-4 text-right font-medium">Pedido</th>
                      <th className="py-2 text-right font-medium">Recibido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pedido.detalles.map((d) => (
                      <tr key={d.id_detalle}>
                        <td className="py-2.5 pr-4">
                          <p className="font-medium text-slate-800">{d.producto}</p>
                          <p className="font-mono text-xs text-slate-400">{d.sku}</p>
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums text-slate-500">
                          {entero(d.cantidad_sugerida)}
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums">
                          {entero(d.cantidad_pedida)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {recibiendo ? (
                            <div className="ml-auto w-24">
                              <Entrada
                                type="number"
                                min="0"
                                step="1"
                                className="text-right tabular-nums"
                                aria-label={`Cantidad recibida de ${d.producto}`}
                                value={recepcion.cantidades[d.id_producto]}
                                onChange={(e) =>
                                  setRecepcion((previo) => ({
                                    ...previo,
                                    cantidades: { ...previo.cantidades, [d.id_producto]: e.target.value },
                                  }))
                                }
                              />
                            </div>
                          ) : (
                            entero(d.cantidad_recibida)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <p className="text-sm text-slate-600">
                  {entero(pedido.total_pedido)}{' '}
                  {pedido.total_pedido === 1 ? 'unidad pedida' : 'unidades pedidas'}
                  {pedido.total_recibido !== null &&
                    ` · ${entero(pedido.total_recibido)} ${pedido.total_recibido === 1 ? 'recibida' : 'recibidas'}`}
                </p>

                {pendiente && puedeOperar && recibiendo && (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs text-slate-500">Si un producto no llegó, déjalo en 0.</span>
                    <Boton variante="exito" onClick={() => confirmarRecepcion(pedido)} disabled={enviando}>
                      {enviando ? 'Registrando...' : 'Confirmar recepción'}
                    </Boton>
                    <Boton variante="secundario" onClick={() => setRecepcion(null)} disabled={enviando}>
                      Volver
                    </Boton>
                  </div>
                )}

                {pendiente && puedeOperar && !recibiendo && cancelando === pedido.id_pedido && (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm text-slate-700">
                      ¿Cancelar el pedido? Lo pedido dejará de contar como en camino.
                    </span>
                    <Boton variante="peligro" onClick={() => cancelar(pedido)} disabled={enviando}>
                      Sí, cancelar
                    </Boton>
                    <Boton variante="secundario" onClick={() => setCancelando(null)} disabled={enviando}>
                      No
                    </Boton>
                  </div>
                )}

                {pendiente && puedeOperar && !recibiendo && cancelando !== pedido.id_pedido && (
                  <div className="flex gap-3">
                    <Boton variante="exito" onClick={() => iniciarRecepcion(pedido)}>
                      Recibir
                    </Boton>
                    <Boton
                      variante="secundario"
                      onClick={() => {
                        setCancelando(pedido.id_pedido);
                        setRecepcion(null);
                      }}
                    >
                      Cancelar
                    </Boton>
                  </div>
                )}
              </div>
            </Tarjeta>
          );
        })
      )}
    </div>
  );
}

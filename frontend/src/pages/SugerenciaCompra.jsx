import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Aviso,
  Boton,
  Campo,
  Cargando,
  Entrada,
  Etiqueta,
  Seleccion,
  Tarjeta,
  Vacio,
  clp,
  decimal,
  entero,
} from '../components/ui.jsx';

const VENTANAS = [14, 28, 56, 90];
const NIVELES = [0.9, 0.95, 0.97, 0.98, 0.99];

const ESTADOS = {
  PEDIR: { texto: 'Pedir', tono: 'alerta' },
  SUFICIENTE: { texto: 'Suficiente', tono: 'entrada' },
  SIN_HISTORIAL: { texto: 'Sin historial', tono: 'neutro' },
  SIN_ROTACION: { texto: 'Sin rotación', tono: 'neutro' },
};

const dias = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;

function textoAviso(aviso, producto) {
  if (aviso === 'VENTA_ESPORADICA') return 'Venta esporádica';
  if (aviso === 'LIMITADO_POR_VENCIMIENTO') return 'Limitado por vencimiento';
  return `${dias(producto.diasExcluidos)} sin stock`;
}

/** 'AAAA-MM-DD' a 'DD/MM', sin pasar por Date para que la zona horaria no corra el día. */
function diaMes(fecha) {
  const [, mes, dia] = fecha.split('-');
  return `${dia}/${mes}`;
}

/**
 * Vista Sugerencia de compra.
 *
 * Muestra, por proveedor, cuánto conviene pedir de cada producto según su venta
 * reciente. La cantidad sugerida se puede corregir antes de crear el pedido, y
 * el mínimo sugerido se aplica al producto con un clic. El cálculo y los
 * permisos los resuelve el backend; aquí solo se presentan.
 */
export default function SugerenciaCompra() {
  const { puede } = useAuth();
  const puedeOperar = puede('ADMINISTRADOR', 'ENCARGADO');

  const [proveedores, setProveedores] = useState([]);
  const [filtros, setFiltros] = useState({ idProveedor: '', ventana: 28, nivelServicio: 0.95 });
  const [datos, setDatos] = useState(null);
  const [cantidades, setCantidades] = useState({});
  const [abiertos, setAbiertos] = useState(() => new Set());
  const [ocupado, setOcupado] = useState(null);
  const [error, setError] = useState(null);
  const [mensaje, setMensaje] = useState(null);

  const cargar = useCallback(() => {
    setDatos(null);
    api
      .sugerenciasCompra({
        idProveedor: filtros.idProveedor || null,
        ventana: filtros.ventana,
        nivelServicio: filtros.nivelServicio,
      })
      .then(({ datos: respuesta }) => {
        // Las cantidades editables parten en la sugerida.
        const iniciales = {};
        respuesta.proveedores.forEach((grupo) =>
          grupo.productos.forEach((p) => {
            iniciales[p.idProducto] = p.cantidadSugerida ? String(p.cantidadSugerida) : '';
          })
        );
        setCantidades(iniciales);
        setDatos(respuesta);
      })
      .catch((fallo) => setError(fallo.message));
  }, [filtros]);

  useEffect(cargar, [cargar]);

  useEffect(() => {
    api
      .listarProveedores()
      .then(({ datos: lista }) => setProveedores(lista))
      .catch(() => {});
  }, []);

  const cantidadDe = (idProducto) => Math.max(Number(cantidades[idProducto]) || 0, 0);

  const alternar = (idProducto) =>
    setAbiertos((previo) => {
      const siguiente = new Set(previo);
      if (siguiente.has(idProducto)) siguiente.delete(idProducto);
      else siguiente.add(idProducto);
      return siguiente;
    });

  async function crearPedido(grupo) {
    const detalles = grupo.productos
      .filter((p) => cantidadDe(p.idProducto) > 0)
      .map((p) => ({
        idProducto: p.idProducto,
        cantidadPedida: cantidadDe(p.idProducto),
        cantidadSugerida: p.cantidadSugerida,
      }));

    setOcupado(`pedido-${grupo.idProveedor}`);
    setError(null);
    setMensaje(null);
    try {
      const { datos: pedido } = await api.crearPedido({ idProveedor: grupo.idProveedor, detalles });
      setMensaje(
        <>
          Pedido #{pedido.id_pedido} creado para {grupo.nombre}: {entero(pedido.total_pedido)}{' '}
          unidades. Lo puedes recibir en{' '}
          <Link to="/pedidos-en-camino" className="font-medium underline">
            Pedidos en camino
          </Link>
          .
        </>
      );
      // Lo pedido ya cuenta como en camino: se recalcula la sugerencia.
      cargar();
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setOcupado(null);
    }
  }

  async function aplicarMinimo(producto) {
    setOcupado(`minimo-${producto.idProducto}`);
    setError(null);
    setMensaje(null);
    try {
      await api.actualizarProducto(producto.idProducto, { stockMinimo: producto.minimoSugerido });
      setMensaje(
        `Mínimo de ${producto.nombre} actualizado de ${producto.minimoActual} a ${producto.minimoSugerido}.`
      );
      setDatos((previo) => ({
        ...previo,
        proveedores: previo.proveedores.map((grupo) => ({
          ...grupo,
          productos: grupo.productos.map((p) =>
            p.idProducto === producto.idProducto ? { ...p, minimoActual: p.minimoSugerido } : p
          ),
        })),
      }));
      window.dispatchEvent(new CustomEvent('inventario-actualizado'));
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold text-slate-900">Sugerencia de compra</h1>
        <p className="text-sm text-slate-500">
          Cuánto pedir de cada producto según lo que vendiste, agrupado por proveedor.
        </p>
      </header>

      <Tarjeta titulo="Parámetros del cálculo">
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo etiqueta="Proveedor" id="filtro-proveedor">
            <Seleccion
              id="filtro-proveedor"
              value={filtros.idProveedor}
              onChange={(e) => setFiltros((f) => ({ ...f, idProveedor: e.target.value }))}
            >
              <option value="">Todos los proveedores</option>
              {proveedores.map((p) => (
                <option key={p.id_proveedor} value={p.id_proveedor}>
                  {p.nombre}
                </option>
              ))}
            </Seleccion>
          </Campo>
          <Campo
            etiqueta="Historial de ventas"
            id="filtro-ventana"
            ayuda="Días completos que se usan para estimar la venta diaria."
          >
            <Seleccion
              id="filtro-ventana"
              value={filtros.ventana}
              onChange={(e) => setFiltros((f) => ({ ...f, ventana: Number(e.target.value) }))}
            >
              {VENTANAS.map((v) => (
                <option key={v} value={v}>
                  Últimos {v} días{v === 28 ? ' (recomendado)' : ''}
                </option>
              ))}
            </Seleccion>
          </Campo>
          <Campo
            etiqueta="Nivel de servicio"
            id="filtro-nivel"
            ayuda="Probabilidad de no quedarte sin stock antes de que llegue el pedido."
          >
            <Seleccion
              id="filtro-nivel"
              value={filtros.nivelServicio}
              onChange={(e) =>
                setFiltros((f) => ({ ...f, nivelServicio: Number(e.target.value) }))
              }
            >
              {NIVELES.map((n) => (
                <option key={n} value={n}>
                  {Math.round(n * 100)} %{n === 0.95 ? ' (recomendado)' : ''}
                </option>
              ))}
            </Seleccion>
          </Campo>
        </div>
        {datos && (
          <p className="mt-4 text-xs text-slate-500">
            Ventas del {diaMes(datos.parametros.ventanaDesde)} al{' '}
            {diaMes(datos.parametros.ventanaHasta)}, en hora de Chile. Con menos de{' '}
            {datos.parametros.minDiasValidos} días con stock no se sugiere cantidad.
          </p>
        )}
      </Tarjeta>

      {error && (
        <Aviso tipo="error" onCerrar={() => setError(null)}>
          {error}
        </Aviso>
      )}
      {mensaje && (
        <Aviso tipo="exito" onCerrar={() => setMensaje(null)}>
          {mensaje}
        </Aviso>
      )}

      {!datos ? (
        <Cargando mensaje="Calculando la sugerencia..." />
      ) : datos.proveedores.length === 0 ? (
        <Tarjeta>
          <Vacio mensaje="Este proveedor no tiene productos activos." />
        </Tarjeta>
      ) : (
        datos.proveedores.map((grupo) => (
          <GrupoProveedor
            key={grupo.idProveedor ?? 'sin-proveedor'}
            grupo={grupo}
            cantidades={cantidades}
            cantidadDe={cantidadDe}
            alCambiar={(idProducto, valor) =>
              setCantidades((previo) => ({ ...previo, [idProducto]: valor }))
            }
            abiertos={abiertos}
            alternar={alternar}
            puedeOperar={puedeOperar}
            ocupado={ocupado}
            alCrearPedido={crearPedido}
            alAplicarMinimo={aplicarMinimo}
          />
        ))
      )}
    </div>
  );
}

/** Sección de un proveedor: tabla de productos, total y botón para crear el pedido. */
function GrupoProveedor({
  grupo,
  cantidades,
  cantidadDe,
  alCambiar,
  abiertos,
  alternar,
  puedeOperar,
  ocupado,
  alCrearPedido,
  alAplicarMinimo,
}) {
  const unidades = grupo.productos.reduce((suma, p) => suma + cantidadDe(p.idProducto), 0);
  const costo = grupo.productos.reduce(
    (suma, p) => suma + (p.precioCosto > 0 ? cantidadDe(p.idProducto) * p.precioCosto : 0),
    0
  );
  const sinPrecio = grupo.productos.filter(
    (p) => cantidadDe(p.idProducto) > 0 && !(p.precioCosto > 0)
  ).length;
  const creando = ocupado === `pedido-${grupo.idProveedor}`;

  const parametros =
    `${grupo.sinProveedor ? 'Se asume que pides' : 'Pides'} cada ${dias(grupo.frecuenciaPedidoDias)} · ` +
    (grupo.diasEntrega === 0
      ? 'entrega el mismo día'
      : `demora ${dias(grupo.diasEntrega)} en entregar`);

  return (
    <Tarjeta
      titulo={grupo.nombre}
      accion={<span className="text-xs text-slate-500">{parametros}</span>}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
              <th className="min-w-36 py-2 pr-4 font-medium">Producto</th>
              <th className="py-2 pr-4 text-right font-medium">Stock</th>
              <th className="py-2 pr-4 text-right font-medium">En camino</th>
              <th className="py-2 pr-4 text-right font-medium">Venta diaria</th>
              <th className="py-2 pr-4 text-right font-medium">A pedir</th>
              <th className="py-2 pr-4 font-medium">Estado</th>
              <th className="py-2 pr-4 text-right font-medium">Mínimo actual</th>
              <th className="py-2 text-right font-medium">Mínimo sugerido</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {grupo.productos.map((p) => {
              const abierto = abiertos.has(p.idProducto);
              const estado = ESTADOS[p.estado];
              return (
                <Fragment key={p.idProducto}>
                  <tr className="align-top hover:bg-slate-50">
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-slate-800">{p.nombre}</p>
                      <p className="font-mono text-xs text-slate-400">{p.sku}</p>
                      <button
                        type="button"
                        onClick={() => alternar(p.idProducto)}
                        aria-expanded={abierto}
                        className="mt-1 text-xs font-medium text-blue-600 hover:text-blue-800"
                      >
                        {abierto ? 'Ocultar cálculo' : 'Ver cálculo'}
                      </button>
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{entero(p.stockActual)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{entero(p.enCamino)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{decimal(p.ventaDiaria)}</td>
                    <td className="py-2.5 pr-4 text-right">
                      <div className="ml-auto w-24">
                        <Entrada
                          type="number"
                          min="0"
                          step="1"
                          className="text-right tabular-nums"
                          aria-label={`Cantidad a pedir de ${p.nombre}`}
                          value={cantidades[p.idProducto] ?? ''}
                          onChange={(e) => alCambiar(p.idProducto, e.target.value)}
                          placeholder="0"
                        />
                      </div>
                      {p.unidadCompra > 1 && (
                        <p className="mt-1 text-xs text-slate-400">pack de {p.unidadCompra}</p>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">
                      <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>
                      {p.avisos.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {p.avisos.map((aviso) => (
                            <Etiqueta key={aviso}>{textoAviso(aviso, p)}</Etiqueta>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums text-slate-500">
                      {entero(p.minimoActual)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums whitespace-nowrap">
                      {entero(p.minimoSugerido)}
                      {puedeOperar &&
                        p.minimoSugerido !== null &&
                        p.minimoSugerido !== p.minimoActual && (
                          <button
                            type="button"
                            onClick={() => alAplicarMinimo(p)}
                            disabled={ocupado !== null}
                            className="ml-2 text-xs font-medium text-blue-600 hover:text-blue-800 disabled:opacity-50"
                          >
                            Aplicar
                          </button>
                        )}
                    </td>
                  </tr>
                  {abierto && (
                    <tr className="bg-slate-50">
                      <td colSpan={8} className="whitespace-pre-line px-3 py-3 text-sm leading-6 text-slate-600">
                        {p.explicacion}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p className="text-sm text-slate-600">
          Total a pedir: <strong className="tabular-nums">{entero(unidades)}</strong>{' '}
          {unidades === 1 ? 'unidad' : 'unidades'}
          {costo > 0 && (
            <>
              {' '}
              · costo estimado <strong className="tabular-nums">{clp(costo)}</strong>
            </>
          )}
          {sinPrecio > 0 && (
            <span className="text-slate-400">
              {' '}
              ({sinPrecio} {sinPrecio === 1 ? 'producto' : 'productos'} sin precio de costo)
            </span>
          )}
        </p>
        {grupo.sinProveedor ? (
          <p className="text-xs text-slate-500">
            Asigna un proveedor habitual a estos productos en el{' '}
            <Link to="/productos" className="font-medium text-blue-600 hover:text-blue-800">
              catálogo
            </Link>{' '}
            para poder crear un pedido.
          </p>
        ) : (
          puedeOperar && (
            <Boton onClick={() => alCrearPedido(grupo)} disabled={unidades === 0 || ocupado !== null}>
              {creando ? 'Creando pedido...' : 'Crear pedido'}
            </Boton>
          )
        )}
      </div>
    </Tarjeta>
  );
}

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Aviso,
  Boton,
  Campo,
  Cargando,
  Confirmacion,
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

// Estados y avisos del cálculo, con la explicación que aparece al pasar el mouse.
const ESTADOS = {
  PEDIR: {
    texto: 'Pedir',
    tono: 'alerta',
    ayuda: 'Lo que tienes más lo que viene en camino no alcanza hasta que llegue el próximo pedido.',
  },
  SUFICIENTE: {
    texto: 'Suficiente',
    tono: 'entrada',
    ayuda: 'Lo que tienes más lo que viene en camino alcanza hasta que llegue el próximo pedido.',
  },
  SIN_HISTORIAL: {
    texto: 'Sin historial',
    tono: 'neutro',
    ayuda: (minDiasValidos) =>
      `Hay menos de ${minDiasValidos} días con stock en el período: no se calcula cantidad ni SMR, así que decides tú cuánto pedir.`,
  },
  SIN_ROTACION: {
    texto: 'Sin rotación',
    tono: 'neutro',
    ayuda: 'No se vendió nada en el período (contando solo los días con stock), así que no se sugiere pedir.',
  },
};

const AVISOS = {
  VENTA_ESPORADICA: {
    texto: () => 'Venta esporádica',
    ayuda: 'Vendió en menos de la mitad de los días con stock: la sugerencia se basa en pocas ventas y es menos confiable.',
  },
  LIMITADO_POR_VENCIMIENTO: {
    texto: () => 'Limitado por vencimiento',
    ayuda: 'Es perecible: la cantidad se recortó a lo que alcanzas a vender antes de que venza.',
  },
  DIAS_EXCLUIDOS: {
    texto: (producto) => `${dias(producto.diasExcluidos)} sin stock`,
    ayuda: 'Días sin stock y sin ventas: no cuentan en el promedio, para que el quiebre no haga parecer que se vende menos.',
  },
};

const dias = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;

function EtiquetaEstado({ producto, minDiasValidos }) {
  const estado = ESTADOS[producto.estado];
  const ayuda = typeof estado.ayuda === 'function' ? estado.ayuda(minDiasValidos) : estado.ayuda;
  return (
    <Etiqueta tono={estado.tono} ayuda={ayuda}>
      {estado.texto}
    </Etiqueta>
  );
}

function EtiquetasAviso({ producto }) {
  return producto.avisos.map((aviso) => (
    <Etiqueta key={aviso} ayuda={AVISOS[aviso].ayuda}>
      {AVISOS[aviso].texto(producto)}
    </Etiqueta>
  ));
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
 * el mínimo recomendado se aplica de a un producto o a varios a la vez. El cálculo y los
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
  // Ids marcados en el diálogo de aplicar mínimos; null mientras está cerrado.
  const [seleccionMinimos, setSeleccionMinimos] = useState(null);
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

  /** Refleja en la tabla los mínimos ya guardados, sin recalcular la sugerencia. */
  function marcarMinimosAplicados(ids) {
    setDatos((previo) => ({
      ...previo,
      proveedores: previo.proveedores.map((grupo) => ({
        ...grupo,
        productos: grupo.productos.map((p) =>
          ids.includes(p.idProducto) ? { ...p, minimoActual: p.minimoSugerido } : p
        ),
      })),
    }));
    window.dispatchEvent(new CustomEvent('inventario-actualizado'));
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
      marcarMinimosAplicados([producto.idProducto]);
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setOcupado(null);
    }
  }

  // Productos cuyo mínimo recomendado difiere del actual, por proveedor.
  const gruposConCambios = useMemo(
    () =>
      (datos?.proveedores ?? [])
        .map((grupo) => ({
          ...grupo,
          productos: grupo.productos.filter(
            (p) => p.minimoSugerido !== null && p.minimoSugerido !== p.minimoActual
          ),
        }))
        .filter((grupo) => grupo.productos.length > 0),
    [datos]
  );
  const conCambios = gruposConCambios.flatMap((grupo) => grupo.productos);

  const alternarSeleccion = (idProducto) =>
    setSeleccionMinimos((previo) => {
      const siguiente = new Set(previo);
      if (siguiente.has(idProducto)) siguiente.delete(idProducto);
      else siguiente.add(idProducto);
      return siguiente;
    });

  /**
   * Aplica los mínimos marcados con el mismo guardado del botón de cada fila, de
   * a uno, para que cada cambio quede en la bitácora. Si uno falla, los demás
   * siguen y el mensaje dice cuáles no se aplicaron.
   */
  async function aplicarMinimosSeleccionados() {
    const elegidos = conCambios.filter((p) => seleccionMinimos.has(p.idProducto));
    setOcupado('minimos');
    setError(null);
    setMensaje(null);

    const aplicados = [];
    const fallidos = [];
    for (const producto of elegidos) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await api.actualizarProducto(producto.idProducto, { stockMinimo: producto.minimoSugerido });
        aplicados.push(producto.idProducto);
      } catch (fallo) {
        fallidos.push(`${producto.nombre} (${fallo.message})`);
      }
    }

    if (aplicados.length > 0) {
      marcarMinimosAplicados(aplicados);
      setMensaje(
        aplicados.length === 1
          ? 'Se actualizó 1 mínimo.'
          : `Se actualizaron ${aplicados.length} mínimos.`
      );
    }
    if (fallidos.length > 0) {
      setError(`No se pudo actualizar el mínimo de: ${fallidos.join('; ')}.`);
    }
    setOcupado(null);
    setSeleccionMinimos(null);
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
            {datos.parametros.minDiasValidos} días con stock no se sugiere cantidad. Pasa el mouse
            sobre cada estado o aviso para ver qué significa.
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

      {datos && puedeOperar && conCambios.length > 0 && (
        <div className="flex justify-end">
          <Boton
            variante="secundario"
            onClick={() =>
              // Sin rotación queda desmarcado: su SMR es 0 solo porque no se vendió en el período.
              setSeleccionMinimos(
                new Set(
                  conCambios.filter((p) => p.estado !== 'SIN_ROTACION').map((p) => p.idProducto)
                )
              )
            }
            disabled={ocupado !== null}
          >
            Aplicar mínimos recomendados ({conCambios.length})
          </Boton>
        </div>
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
            minDiasValidos={datos.parametros.minDiasValidos}
          />
        ))
      )}

      <Confirmacion
        abierta={seleccionMinimos !== null}
        titulo="¿Aplicar los mínimos recomendados?"
        textoConfirmar={
          ocupado === 'minimos'
            ? 'Aplicando...'
            : seleccionMinimos?.size === 1
              ? 'Aplicar 1 mínimo'
              : `Aplicar ${seleccionMinimos?.size ?? 0} mínimos`
        }
        varianteConfirmar="primario"
        onConfirmar={aplicarMinimosSeleccionados}
        onCancelar={() => setSeleccionMinimos(null)}
        ocupado={ocupado === 'minimos'}
        confirmarDeshabilitado={!seleccionMinimos?.size}
        amplio
      >
        <p>
          El stock mínimo actual (SMA) de cada producto marcado pasa a ser el recomendado (SMR).
          Desmarca los que prefieras mantener: un mínimo calculado con venta esporádica es menos
          confiable.
        </p>
        {conCambios.some((p) => p.estado === 'SIN_ROTACION') && (
          <p>
            Los productos <strong className="text-slate-900">sin rotación</strong> vienen
            desmarcados: su SMR es 0 solo porque no se vendieron en el período.
          </p>
        )}
        {seleccionMinimos && (
          <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {gruposConCambios.map((grupo) => (
              <div key={grupo.idProveedor ?? 'sin-proveedor'}>
                <p className="sticky top-0 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-500">
                  {grupo.nombre}
                </p>
                {grupo.productos.map((p) => (
                  <label
                    key={p.idProducto}
                    className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0 rounded border-slate-300"
                      checked={seleccionMinimos.has(p.idProducto)}
                      onChange={() => alternarSeleccion(p.idProducto)}
                      disabled={ocupado === 'minimos'}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-slate-800">{p.nombre}</span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        <EtiquetaEstado
                          producto={p}
                          minDiasValidos={datos.parametros.minDiasValidos}
                        />
                        <EtiquetasAviso producto={p} />
                      </span>
                    </span>
                    <span className="whitespace-nowrap tabular-nums text-slate-500">
                      {entero(p.minimoActual)} →{' '}
                      <strong className="text-slate-900">{entero(p.minimoSugerido)}</strong>
                    </span>
                  </label>
                ))}
              </div>
            ))}
          </div>
        )}
        {seleccionMinimos && (
          <p className="text-xs text-slate-500">
            {seleccionMinimos.size} de {conCambios.length} marcados.
          </p>
        )}
      </Confirmacion>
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
  minDiasValidos,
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
            <tr className="border-b border-slate-200 text-left text-xs whitespace-nowrap uppercase text-slate-500">
              <th className="min-w-36 py-2 pr-4 font-medium">Producto</th>
              <th className="py-2 pr-4 text-right font-medium">Stock</th>
              <th className="py-2 pr-4 text-right font-medium">En camino</th>
              <th className="py-2 pr-4 text-right font-medium">Venta diaria</th>
              <th className="py-2 pr-4 text-right font-medium">A pedir</th>
              <th className="py-2 pr-4 font-medium">Estado</th>
              <th className="py-2 pr-4 text-right font-medium">
                <abbr title="Stock mínimo actual" className="cursor-help">
                  SMA
                </abbr>
              </th>
              <th className="py-2 pr-4 text-right font-medium">
                <abbr title="Stock mínimo recomendado" className="cursor-help">
                  SMR
                </abbr>
              </th>
              {/* Columna propia para "Aplicar": así los números de SMR quedan alineados. */}
              <th className="w-0 py-2">
                <span className="sr-only">Aplicar mínimo</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {grupo.productos.map((p) => {
              const abierto = abiertos.has(p.idProducto);
              return (
                <Fragment key={p.idProducto}>
                  <tr className="align-top hover:bg-slate-50">
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-balance text-slate-800">{p.nombre}</p>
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
                    </td>
                    <td className="py-2.5 pr-4">
                      <EtiquetaEstado producto={p} minDiasValidos={minDiasValidos} />
                      {p.avisos.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          <EtiquetasAviso producto={p} />
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums text-slate-500">
                      {entero(p.minimoActual)}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">
                      {entero(p.minimoSugerido)}
                    </td>
                    {/* py-2: el botón es más alto que una línea de texto y así queda centrado con los números. */}
                    <td className="w-0 py-2 text-right whitespace-nowrap">
                      {puedeOperar &&
                        p.minimoSugerido !== null &&
                        p.minimoSugerido !== p.minimoActual && (
                          <Boton
                            variante="secundario"
                            tamano="chico"
                            onClick={() => alAplicarMinimo(p)}
                            disabled={ocupado !== null}
                            aria-label={`Aplicar el mínimo recomendado a ${p.nombre}`}
                          >
                            Aplicar
                          </Boton>
                        )}
                    </td>
                  </tr>
                  {abierto && (
                    <tr className="bg-slate-50">
                      <td colSpan={9} className="whitespace-pre-line px-3 py-3 text-sm leading-6 text-slate-600">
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

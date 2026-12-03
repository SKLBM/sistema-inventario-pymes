import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import {
  Aviso,
  AreaTexto,
  Boton,
  Campo,
  Entrada,
  Etiqueta,
  Seleccion,
  Tarjeta,
  Vacio,
  fechaHora,
} from '../components/ui.jsx';

/**
 * Vistas Ingresar Mercadería y Retirar Mercadería
 * (sección 5.5 y wireframe de la Figura 3 del portafolio).
 *
 * El formulario prioriza la rapidez de captura y el panel lateral muestra las
 * últimas operaciones del mismo tipo, para facilitar el control visual. Los
 * errores devueltos por los puntos de control PC3 y PC4 se presentan junto al
 * campo correspondiente.
 */
export default function Movimiento({ tipo }) {
  const esEntrada = tipo === 'ENTRADA';

  const [productos, setProductos] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const [recientes, setRecientes] = useState([]);
  const [formulario, setFormulario] = useState({
    idProducto: '',
    cantidad: '',
    idProveedor: '',
    motivo: esEntrada ? 'COMPRA' : 'VENTA',
    observacion: '',
  });
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState(null);
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const cargarDatos = () => {
    Promise.all([api.listarProductos(), api.listarMovimientos({ tipo, limite: 6 })])
      .then(([p, m]) => {
        setProductos(p.datos);
        setRecientes(m.datos);
      })
      .catch((fallo) => setError(fallo.message));
  };

  useEffect(() => {
    cargarDatos();
    if (esEntrada) {
      api
        .listarProveedores()
        .then(({ datos }) => setProveedores(datos))
        .catch(() => {});
    }
    // Al cambiar de vista se limpia el formulario y los mensajes previos.
    setFormulario({
      idProducto: '',
      cantidad: '',
      idProveedor: '',
      motivo: esEntrada ? 'COMPRA' : 'VENTA',
      observacion: '',
    });
    setMensaje(null);
    setError(null);
    setErrores({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo]);

  const productoSeleccionado = useMemo(
    () => productos.find((p) => String(p.id_producto) === String(formulario.idProducto)),
    [productos, formulario.idProducto]
  );

  // Solo la compra viene de un proveedor; un ajuste o una devolución no lo llevan.
  const esCompra = esEntrada && formulario.motivo === 'COMPRA';

  const actualizar = (campo) => (evento) => {
    setFormulario((previo) => ({ ...previo, [campo]: evento.target.value }));
    setErrores((previo) => ({ ...previo, [campo]: undefined }));
  };

  async function enviar(evento) {
    evento.preventDefault();
    setMensaje(null);
    setError(null);
    setErrores({});
    setEnviando(true);

    try {
      const { datos } = await api.registrarMovimiento({
        idProducto: Number(formulario.idProducto),
        tipo,
        cantidad: Number(formulario.cantidad),
        motivo: formulario.motivo || null,
        idProveedor: esCompra && formulario.idProveedor ? Number(formulario.idProveedor) : null,
        observacion: formulario.observacion.trim() || null,
      });

      setMensaje({
        texto: `${esEntrada ? 'Ingreso' : 'Retiro'} registrado: ${datos.producto.nombre}. Stock actualizado de ${datos.stockAnterior} a ${datos.stockResultante} unidades.`,
        alerta: datos.alertaGenerada
          ? `El producto quedó en ${datos.stockResultante} unidades, en o bajo su mínimo de ${datos.alerta.stockMinimo}. Se generó una alerta de reposición.`
          : null,
      });

      setFormulario((previo) => ({ ...previo, cantidad: '', observacion: '' }));
      cargarDatos();
      // Avisa al resto de la aplicación para refrescar el contador de alertas.
      window.dispatchEvent(new CustomEvent('inventario-actualizado'));
    } catch (fallo) {
      // PC3: el backend devuelve el detalle por campo.
      if (fallo.codigo === 'PC3_VALIDACION' && Array.isArray(fallo.detalles)) {
        const porCampo = {};
        fallo.detalles.forEach((d) => {
          porCampo[d.campo] = d.mensaje;
        });
        setErrores(porCampo);
        setError('Revise los campos marcados.');
      } else {
        // PC4 y demás errores de negocio.
        setError(fallo.message);
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold text-slate-900">
          {esEntrada ? 'Ingresar mercadería al inventario' : 'Retirar mercadería del inventario'}
        </h1>
        <p className="text-sm text-slate-500">
          {esEntrada
            ? 'Compras a proveedor, devoluciones de clientes y ajustes de inventario.'
            : 'Venta, merma, vencimiento o devolución de productos. Solo las ventas cuentan para la sugerencia de compra.'}
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-5">
        <Tarjeta titulo="Datos del movimiento" className="lg:col-span-3">
          <form onSubmit={enviar} className="space-y-4">
            {error && <Aviso tipo="error" onCerrar={() => setError(null)}>{error}</Aviso>}
            {mensaje && (
              <Aviso tipo={mensaje.alerta ? 'alerta' : 'exito'} onCerrar={() => setMensaje(null)}>
                <p>{mensaje.texto}</p>
                {mensaje.alerta && <p className="font-medium">{mensaje.alerta}</p>}
              </Aviso>
            )}

            <Campo etiqueta="Producto" id="idProducto" error={errores.idProducto}>
              <Seleccion
                id="idProducto"
                required
                value={formulario.idProducto}
                onChange={actualizar('idProducto')}
              >
                <option value="">Seleccione un producto...</option>
                {productos.map((p) => (
                  <option key={p.id_producto} value={p.id_producto}>
                    {p.sku} — {p.nombre} (stock: {p.stock_actual})
                  </option>
                ))}
              </Seleccion>
            </Campo>

            {productoSeleccionado && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-4 py-3 text-sm">
                <span className="text-slate-600">
                  Stock actual:{' '}
                  <strong className="tabular-nums">{productoSeleccionado.stock_actual}</strong>
                </span>
                <span className="text-slate-600">
                  Mínimo:{' '}
                  <strong className="tabular-nums">{productoSeleccionado.stock_minimo}</strong>
                </span>
                {productoSeleccionado.en_alerta && <Etiqueta tono="critico">Bajo el mínimo</Etiqueta>}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Campo
                etiqueta="Cantidad"
                id="cantidad"
                error={errores.cantidad}
                ayuda={
                  !esEntrada && productoSeleccionado
                    ? `Máximo disponible: ${productoSeleccionado.stock_actual}`
                    : undefined
                }
              >
                <Entrada
                  id="cantidad"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={formulario.cantidad}
                  onChange={actualizar('cantidad')}
                  placeholder="0"
                />
              </Campo>

              <Campo etiqueta="Motivo" id="motivo" error={errores.motivo}>
                <Seleccion id="motivo" value={formulario.motivo} onChange={actualizar('motivo')}>
                  {esEntrada ? (
                    <>
                      <option value="COMPRA">Compra a proveedor</option>
                      <option value="DEVOLUCION">Devolución de cliente</option>
                      <option value="AJUSTE">Ajuste de inventario</option>
                    </>
                  ) : (
                    <>
                      <option value="VENTA">Venta</option>
                      <option value="MERMA">Merma o producto dañado</option>
                      <option value="VENCIMIENTO">Vencimiento</option>
                      <option value="DEVOLUCION">Devolución a proveedor</option>
                      <option value="AJUSTE">Ajuste de inventario</option>
                    </>
                  )}
                </Seleccion>
              </Campo>
            </div>

            {esCompra && (
              <Campo etiqueta="Proveedor" id="idProveedor" error={errores.idProveedor}>
                <Seleccion
                  id="idProveedor"
                  required
                  value={formulario.idProveedor}
                  onChange={actualizar('idProveedor')}
                >
                  <option value="">Seleccione un proveedor...</option>
                  {proveedores.map((p) => (
                    <option key={p.id_proveedor} value={p.id_proveedor}>
                      {p.nombre}
                    </option>
                  ))}
                </Seleccion>
              </Campo>
            )}

            <Campo etiqueta="Observaciones" id="observacion" error={errores.observacion}>
              <AreaTexto
                id="observacion"
                value={formulario.observacion}
                onChange={actualizar('observacion')}
                placeholder="Guía de despacho, número de boleta, detalle de la merma..."
              />
            </Campo>

            <div className="flex gap-3 pt-2">
              <Boton tipo="submit" variante={esEntrada ? 'exito' : 'primario'} disabled={enviando}>
                {enviando ? 'Registrando...' : `Registrar ${esEntrada ? 'ingreso' : 'retiro'}`}
              </Boton>
              <Boton
                variante="secundario"
                onClick={() =>
                  setFormulario({
                    idProducto: '',
                    cantidad: '',
                    idProveedor: '',
                    motivo: esEntrada ? 'COMPRA' : 'VENTA',
                    observacion: '',
                  })
                }
              >
                Limpiar
              </Boton>
            </div>
          </form>
        </Tarjeta>

        <Tarjeta
          titulo={`Últimos ${esEntrada ? 'ingresos' : 'retiros'} registrados`}
          className="lg:col-span-2"
        >
          {recientes.length === 0 ? (
            <Vacio mensaje="Sin movimientos registrados." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {recientes.map((m) => (
                <li key={m.id_movimiento} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">{m.producto}</p>
                      <p className="text-xs text-slate-500">
                        {fechaHora(m.fecha)} · {m.usuario}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={`text-sm font-semibold tabular-nums ${
                          esEntrada ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {esEntrada ? '+' : '−'}
                        {m.cantidad}
                      </p>
                      <p className="text-xs text-slate-500">queda {m.stock_resultante}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>
    </div>
  );
}

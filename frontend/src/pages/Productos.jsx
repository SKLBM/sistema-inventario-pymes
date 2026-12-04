import { useCallback, useEffect, useState } from 'react';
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
} from '../components/ui.jsx';

const FORMULARIO_VACIO = {
  sku: '',
  nombre: '',
  idCategoria: '',
  precioCosto: '',
  stockActual: '',
  stockMinimo: '',
  idProveedor: '',
  unidadCompra: '1',
  vidaUtilDias: '',
};

/**
 * Vista Catálogo de Productos (sección 5.5 del portafolio).
 * CRUD completo con búsqueda por nombre, SKU y categoría. El stock actual solo
 * puede fijarse al crear el producto: después cambia únicamente mediante
 * movimientos registrados, para que el historial explique cada variación.
 */
export default function Productos() {
  const { esAdministrador } = useAuth();

  const [productos, setProductos] = useState(null);
  const [categorias, setCategorias] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const [filtros, setFiltros] = useState({ buscar: '', idCategoria: '', soloAlertas: false });
  const [formulario, setFormulario] = useState(FORMULARIO_VACIO);
  const [editando, setEditando] = useState(null);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [mensaje, setMensaje] = useState(null);
  const [enviando, setEnviando] = useState(false);
  // Producto cuya baja espera confirmación en el diálogo.
  const [bajaPendiente, setBajaPendiente] = useState(null);
  const [dandoDeBaja, setDandoDeBaja] = useState(false);

  const cargar = useCallback(() => {
    api
      .listarProductos({
        buscar: filtros.buscar || null,
        idCategoria: filtros.idCategoria || null,
        soloAlertas: filtros.soloAlertas ? 'true' : null,
      })
      .then(({ datos }) => setProductos(datos))
      .catch((fallo) => setError(fallo.message));
  }, [filtros]);

  useEffect(() => {
    const temporizador = setTimeout(cargar, 250);
    return () => clearTimeout(temporizador);
  }, [cargar]);

  useEffect(() => {
    api
      .listarCategorias()
      .then(({ datos }) => setCategorias(datos))
      .catch(() => {});
    api
      .listarProveedores()
      .then(({ datos }) => setProveedores(datos))
      .catch(() => {});
  }, []);

  const actualizar = (campo) => (evento) => {
    setFormulario((previo) => ({ ...previo, [campo]: evento.target.value }));
    setErrores((previo) => ({ ...previo, [campo]: undefined }));
  };

  function abrirNuevo() {
    setEditando(null);
    setFormulario(FORMULARIO_VACIO);
    setErrores({});
    setMostrarFormulario(true);
  }

  function abrirEdicion(producto) {
    setEditando(producto.id_producto);
    setFormulario({
      sku: producto.sku,
      nombre: producto.nombre,
      idCategoria: producto.id_categoria || '',
      precioCosto: producto.precio_costo,
      stockActual: producto.stock_actual,
      stockMinimo: producto.stock_minimo,
      idProveedor: producto.id_proveedor || '',
      unidadCompra: String(producto.unidad_compra),
      vidaUtilDias: producto.vida_util_dias ? String(producto.vida_util_dias) : '',
    });
    setErrores({});
    setMostrarFormulario(true);
  }

  async function enviar(evento) {
    evento.preventDefault();
    setError(null);
    setMensaje(null);
    setErrores({});
    setEnviando(true);

    const cuerpo = {
      sku: formulario.sku.trim(),
      nombre: formulario.nombre.trim(),
      idCategoria: formulario.idCategoria ? Number(formulario.idCategoria) : null,
      precioCosto: Number(formulario.precioCosto) || 0,
      stockMinimo: Number(formulario.stockMinimo) || 0,
      idProveedor: formulario.idProveedor ? Number(formulario.idProveedor) : null,
      // Vacío equivale a 1; un 0 o un decimal lo rechaza el backend junto al campo (PC3).
      unidadCompra: formulario.unidadCompra === '' ? 1 : Number(formulario.unidadCompra),
      vidaUtilDias: formulario.vidaUtilDias ? Number(formulario.vidaUtilDias) : null,
    };

    try {
      if (editando) {
        await api.actualizarProducto(editando, cuerpo);
        setMensaje('Producto actualizado correctamente.');
      } else {
        await api.crearProducto({ ...cuerpo, stockActual: Number(formulario.stockActual) || 0 });
        setMensaje('Producto agregado al catálogo.');
      }
      setMostrarFormulario(false);
      setFormulario(FORMULARIO_VACIO);
      setEditando(null);
      cargar();
      // Un cambio de mínimo puede abrir o cerrar una alerta: se actualiza el contador.
      window.dispatchEvent(new CustomEvent('inventario-actualizado'));
    } catch (fallo) {
      if (fallo.codigo === 'PC3_VALIDACION' && Array.isArray(fallo.detalles)) {
        const porCampo = {};
        fallo.detalles.forEach((d) => {
          porCampo[d.campo] = d.mensaje;
        });
        setErrores(porCampo);
        setError('Revise los campos marcados.');
      } else {
        setError(fallo.message);
      }
    } finally {
      setEnviando(false);
    }
  }

  async function confirmarBaja() {
    const producto = bajaPendiente;
    setError(null);
    setMensaje(null);
    setDandoDeBaja(true);
    try {
      await api.eliminarProducto(producto.id_producto);
      setMensaje(`El producto ${producto.sku} fue dado de baja del catálogo.`);
      if (editando === producto.id_producto) {
        setMostrarFormulario(false);
        setEditando(null);
      }
      cargar();
      // La baja resuelve la alerta activa del producto, si la tenía.
      window.dispatchEvent(new CustomEvent('inventario-actualizado'));
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setDandoDeBaja(false);
      setBajaPendiente(null);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Catálogo de productos</h1>
          <p className="text-sm text-slate-500">
            {productos ? `${productos.length} productos activos` : 'Cargando catálogo...'}
          </p>
        </div>
        <Boton onClick={abrirNuevo}>Agregar producto</Boton>
      </header>

      {error && <Aviso tipo="error" onCerrar={() => setError(null)}>{error}</Aviso>}
      {mensaje && <Aviso tipo="exito" onCerrar={() => setMensaje(null)}>{mensaje}</Aviso>}

      {mostrarFormulario && (
        <Tarjeta titulo={editando ? 'Editar producto' : 'Nuevo producto'}>
          <form onSubmit={enviar} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="SKU" id="sku" error={errores.sku}>
                <Entrada
                  id="sku"
                  required
                  value={formulario.sku}
                  onChange={actualizar('sku')}
                  placeholder="FER-004"
                />
              </Campo>
              <Campo etiqueta="Nombre del producto" id="nombre" error={errores.nombre}>
                <Entrada
                  id="nombre"
                  required
                  value={formulario.nombre}
                  onChange={actualizar('nombre')}
                  placeholder="Alicate universal 8&quot;"
                />
              </Campo>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Campo etiqueta="Categoría" id="idCategoria" error={errores.idCategoria}>
                <Seleccion
                  id="idCategoria"
                  value={formulario.idCategoria}
                  onChange={actualizar('idCategoria')}
                >
                  <option value="">Sin categoría</option>
                  {categorias.map((c) => (
                    <option key={c.id_categoria} value={c.id_categoria}>
                      {c.nombre}
                    </option>
                  ))}
                </Seleccion>
              </Campo>

              <Campo etiqueta="Precio de costo" id="precioCosto" error={errores.precioCosto}>
                <Entrada
                  id="precioCosto"
                  type="number"
                  min="0"
                  step="1"
                  value={formulario.precioCosto}
                  onChange={actualizar('precioCosto')}
                  placeholder="0"
                />
              </Campo>

              <Campo
                etiqueta={editando ? 'Stock actual' : 'Stock inicial'}
                id="stockActual"
                error={errores.stockActual}
                ayuda={editando ? 'Solo cambia con movimientos' : undefined}
              >
                <Entrada
                  id="stockActual"
                  type="number"
                  min="0"
                  step="1"
                  disabled={Boolean(editando)}
                  value={formulario.stockActual}
                  onChange={actualizar('stockActual')}
                  placeholder="0"
                />
              </Campo>

              <Campo etiqueta="Stock mínimo" id="stockMinimo" error={errores.stockMinimo}>
                <Entrada
                  id="stockMinimo"
                  type="number"
                  min="0"
                  step="1"
                  value={formulario.stockMinimo}
                  onChange={actualizar('stockMinimo')}
                  placeholder="0"
                />
              </Campo>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Campo
                etiqueta="Proveedor habitual"
                id="idProveedor"
                error={errores.idProveedor}
                ayuda="Agrupa la sugerencia de compra y define cada cuánto se pide."
              >
                <Seleccion
                  id="idProveedor"
                  value={formulario.idProveedor}
                  onChange={actualizar('idProveedor')}
                >
                  <option value="">Sin proveedor habitual</option>
                  {proveedores.map((p) => (
                    <option key={p.id_proveedor} value={p.id_proveedor}>
                      {p.nombre}
                    </option>
                  ))}
                </Seleccion>
              </Campo>

              <Campo etiqueta="Unidad de compra" id="unidadCompra" error={errores.unidadCompra}>
                <Entrada
                  id="unidadCompra"
                  type="number"
                  min="1"
                  step="1"
                  value={formulario.unidadCompra}
                  onChange={actualizar('unidadCompra')}
                />
              </Campo>

              <Campo
                etiqueta="Vida útil (días)"
                id="vidaUtilDias"
                error={errores.vidaUtilDias}
                ayuda="Déjalo vacío si el producto no vence."
              >
                <Entrada
                  id="vidaUtilDias"
                  type="number"
                  min="1"
                  step="1"
                  value={formulario.vidaUtilDias}
                  onChange={actualizar('vidaUtilDias')}
                  placeholder="No vence"
                />
              </Campo>
            </div>

            <div className="flex gap-3 pt-1">
              <Boton tipo="submit" disabled={enviando}>
                {enviando ? 'Guardando...' : editando ? 'Guardar cambios' : 'Agregar producto'}
              </Boton>
              <Boton variante="secundario" onClick={() => setMostrarFormulario(false)}>
                Cancelar
              </Boton>
            </div>
          </form>
        </Tarjeta>
      )}

      <Tarjeta>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Entrada
            type="search"
            placeholder="Buscar por nombre o SKU..."
            aria-label="Buscar productos"
            value={filtros.buscar}
            onChange={(e) => setFiltros((f) => ({ ...f, buscar: e.target.value }))}
          />
          <Seleccion
            aria-label="Filtrar por categoría"
            value={filtros.idCategoria}
            onChange={(e) => setFiltros((f) => ({ ...f, idCategoria: e.target.value }))}
          >
            <option value="">Todas las categorías</option>
            {categorias.map((c) => (
              <option key={c.id_categoria} value={c.id_categoria}>
                {c.nombre}
              </option>
            ))}
          </Seleccion>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="size-4 rounded border-slate-300"
              checked={filtros.soloAlertas}
              onChange={(e) => setFiltros((f) => ({ ...f, soloAlertas: e.target.checked }))}
            />
            Solo productos bajo el mínimo
          </label>
        </div>

        {!productos ? (
          <Cargando />
        ) : productos.length === 0 ? (
          <Vacio mensaje="No se encontraron productos con esos criterios." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4 font-medium">SKU</th>
                  <th className="py-2 pr-4 font-medium">Producto</th>
                  <th className="py-2 pr-4 font-medium">Categoría</th>
                  <th className="py-2 pr-4 text-right font-medium">Costo</th>
                  <th className="py-2 pr-4 text-right font-medium">Stock</th>
                  <th className="py-2 pr-4 text-right font-medium">Mínimo</th>
                  <th className="py-2 pr-4 font-medium">Estado</th>
                  <th className="py-2 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {productos.map((p) => (
                  <tr key={p.id_producto} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-500">{p.sku}</td>
                    <td className="py-2.5 pr-4 font-medium text-slate-800">{p.nombre}</td>
                    <td className="py-2.5 pr-4 text-slate-500">{p.categoria || '—'}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{clp(p.precio_costo)}</td>
                    <td
                      className={`py-2.5 pr-4 text-right font-semibold tabular-nums ${
                        p.en_alerta ? 'text-red-600' : 'text-slate-800'
                      }`}
                    >
                      {p.stock_actual}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums text-slate-500">
                      {p.stock_minimo}
                    </td>
                    <td className="py-2.5 pr-4">
                      {p.en_alerta ? (
                        <Etiqueta tono="critico">Bajo el mínimo</Etiqueta>
                      ) : (
                        <Etiqueta tono="neutro">Normal</Etiqueta>
                      )}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex gap-2">
                        <Boton
                          variante="secundario"
                          tamano="chico"
                          onClick={() => abrirEdicion(p)}
                          aria-label={`Editar ${p.nombre}`}
                        >
                          Editar
                        </Boton>
                        {esAdministrador && (
                          <Boton
                            variante="peligroSuave"
                            tamano="chico"
                            onClick={() => setBajaPendiente(p)}
                            aria-label={`Dar de baja ${p.nombre}`}
                          >
                            Dar de baja
                          </Boton>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>

      <Confirmacion
        abierta={Boolean(bajaPendiente)}
        titulo="¿Dar de baja este producto?"
        textoConfirmar={dandoDeBaja ? 'Dando de baja...' : 'Dar de baja'}
        onConfirmar={confirmarBaja}
        onCancelar={() => setBajaPendiente(null)}
        ocupado={dandoDeBaja}
      >
        {bajaPendiente && (
          <>
            <p>
              <strong className="text-slate-900">{bajaPendiente.nombre}</strong> ({bajaPendiente.sku})
              dejará de aparecer en el catálogo y en la sugerencia de compra, y no se podrán registrar
              ingresos ni retiros de él.
            </p>
            <p>Su historial de movimientos se conserva. La baja no se puede deshacer desde el sistema.</p>
          </>
        )}
      </Confirmacion>
    </div>
  );
}

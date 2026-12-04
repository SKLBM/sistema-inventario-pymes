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
  Tarjeta,
  Vacio,
} from '../components/ui.jsx';

const FORMULARIO_VACIO = {
  nombre: '',
  contacto: '',
  telefono: '',
  frecuenciaPedidoDias: '7',
  diasEntrega: '1',
};

const dias = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;
const productos = (n) => `${n} ${n === 1 ? 'producto' : 'productos'}`;

/**
 * Vista Proveedores. Además de los datos de contacto, cada proveedor tiene la
 * frecuencia con que se le hace pedido (R) y los días que demora en entregar
 * (L), que la sugerencia de compra usa para calcular cuánto pedir. Solo el
 * administrador puede dar de baja a un proveedor.
 */
export default function Proveedores() {
  const { puede } = useAuth();
  const puedeEditar = puede('ADMINISTRADOR', 'ENCARGADO');
  const puedeDarDeBaja = puede('ADMINISTRADOR');

  const [proveedores, setProveedores] = useState(null);
  const [formulario, setFormulario] = useState(FORMULARIO_VACIO);
  const [editando, setEditando] = useState(null);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [mensaje, setMensaje] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(() => {
    api
      .listarProveedores()
      .then(({ datos }) => setProveedores(datos))
      .catch((fallo) => setError(fallo.message));
  }, []);

  useEffect(cargar, [cargar]);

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

  function abrirEdicion(proveedor) {
    setEditando(proveedor.id_proveedor);
    setFormulario({
      nombre: proveedor.nombre,
      contacto: proveedor.contacto || '',
      telefono: proveedor.telefono || '',
      frecuenciaPedidoDias: String(proveedor.frecuencia_pedido_dias),
      diasEntrega: String(proveedor.dias_entrega),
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
      nombre: formulario.nombre.trim(),
      contacto: formulario.contacto.trim() || null,
      telefono: formulario.telefono.trim() || null,
      frecuenciaPedidoDias: Number(formulario.frecuenciaPedidoDias),
      diasEntrega: Number(formulario.diasEntrega),
    };

    try {
      if (editando) {
        await api.actualizarProveedor(editando, cuerpo);
        setMensaje('Proveedor actualizado correctamente.');
      } else {
        await api.crearProveedor(cuerpo);
        setMensaje('Proveedor agregado.');
      }
      setMostrarFormulario(false);
      setFormulario(FORMULARIO_VACIO);
      setEditando(null);
      cargar();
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

  // Proveedor cuya baja espera confirmación.
  const [bajaPendiente, setBajaPendiente] = useState(null);
  const [dandoDeBaja, setDandoDeBaja] = useState(false);

  async function confirmarBaja() {
    const proveedor = bajaPendiente;
    setError(null);
    setMensaje(null);
    setDandoDeBaja(true);
    try {
      const { datos } = await api.desactivarProveedor(proveedor.id_proveedor);
      setMensaje(
        datos.productosSinProveedor > 0
          ? `${proveedor.nombre} fue dado de baja. ${productos(datos.productosSinProveedor)} ${
              datos.productosSinProveedor === 1 ? 'quedó' : 'quedaron'
            } sin proveedor habitual.`
          : `${proveedor.nombre} fue dado de baja.`
      );
      if (editando === proveedor.id_proveedor) {
        setMostrarFormulario(false);
        setEditando(null);
      }
      cargar();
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
          <h1 className="text-xl font-semibold text-slate-900">Proveedores</h1>
          <p className="text-sm text-slate-500">
            {proveedores ? `${proveedores.length} proveedores activos` : 'Cargando proveedores...'}
          </p>
        </div>
        {puedeEditar && <Boton onClick={abrirNuevo}>Agregar proveedor</Boton>}
      </header>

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

      {mostrarFormulario && (
        <Tarjeta titulo={editando ? 'Editar proveedor' : 'Nuevo proveedor'}>
          <form onSubmit={enviar} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Campo etiqueta="Nombre" id="nombre" error={errores.nombre}>
                <Entrada
                  id="nombre"
                  required
                  value={formulario.nombre}
                  onChange={actualizar('nombre')}
                  placeholder="Distribuidora Central Ltda."
                />
              </Campo>
              <Campo etiqueta="Contacto" id="contacto" error={errores.contacto}>
                <Entrada
                  id="contacto"
                  value={formulario.contacto}
                  onChange={actualizar('contacto')}
                  placeholder="Nombre de la persona de contacto"
                />
              </Campo>
              <Campo etiqueta="Teléfono" id="telefono" error={errores.telefono}>
                <Entrada
                  id="telefono"
                  value={formulario.telefono}
                  onChange={actualizar('telefono')}
                  placeholder="+56 9 1234 5678"
                />
              </Campo>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Campo
                etiqueta="Frecuencia de pedido (días)"
                id="frecuenciaPedidoDias"
                error={errores.frecuenciaPedidoDias}
                ayuda="Cada cuántos días le haces pedido."
              >
                <Entrada
                  id="frecuenciaPedidoDias"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={formulario.frecuenciaPedidoDias}
                  onChange={actualizar('frecuenciaPedidoDias')}
                />
              </Campo>
              <Campo
                etiqueta="Días de entrega"
                id="diasEntrega"
                error={errores.diasEntrega}
                ayuda="Días que demora en entregar. Usa 0 si compras en un mayorista."
              >
                <Entrada
                  id="diasEntrega"
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={formulario.diasEntrega}
                  onChange={actualizar('diasEntrega')}
                />
              </Campo>
            </div>

            <div className="flex gap-3 pt-1">
              <Boton tipo="submit" disabled={enviando}>
                {enviando ? 'Guardando...' : editando ? 'Guardar cambios' : 'Agregar proveedor'}
              </Boton>
              <Boton variante="secundario" onClick={() => setMostrarFormulario(false)}>
                Cancelar
              </Boton>
            </div>
          </form>
        </Tarjeta>
      )}

      <Tarjeta>
        {!proveedores ? (
          <Cargando />
        ) : proveedores.length === 0 ? (
          <Vacio mensaje="Aún no hay proveedores registrados." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4 font-medium">Proveedor</th>
                  <th className="py-2 pr-4 font-medium">Teléfono</th>
                  <th className="py-2 pr-4 font-medium">Pides cada</th>
                  <th className="py-2 pr-4 font-medium">Demora en entregar</th>
                  <th className="py-2 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {proveedores.map((p) => (
                  <tr key={p.id_proveedor} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-slate-800">{p.nombre}</p>
                      <p className="text-xs text-slate-500">{p.contacto || 'Sin contacto'}</p>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-500">{p.telefono || '—'}</td>
                    <td className="py-2.5 pr-4 tabular-nums">{dias(p.frecuencia_pedido_dias)}</td>
                    <td className="py-2.5 pr-4 tabular-nums">
                      {p.dias_entrega === 0 ? 'El mismo día' : dias(p.dias_entrega)}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex gap-2">
                        {puedeEditar && (
                          <Boton
                            variante="secundario"
                            tamano="chico"
                            onClick={() => abrirEdicion(p)}
                            aria-label={`Editar ${p.nombre}`}
                          >
                            Editar
                          </Boton>
                        )}
                        {puedeDarDeBaja && (
                          <Boton
                            variante="peligroSuave"
                            tamano="chico"
                            onClick={() => setBajaPendiente(p)}
                            aria-label={`Dar de baja a ${p.nombre}`}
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
        titulo="¿Dar de baja este proveedor?"
        textoConfirmar={dandoDeBaja ? 'Dando de baja...' : 'Dar de baja'}
        onConfirmar={confirmarBaja}
        onCancelar={() => setBajaPendiente(null)}
        ocupado={dandoDeBaja}
      >
        {bajaPendiente && (
          <>
            <p>
              <strong className="text-slate-900">{bajaPendiente.nombre}</strong> dejará de aparecer
              en el listado y no se le podrán hacer pedidos ni registrar compras.
            </p>
            {bajaPendiente.total_productos > 0 && (
              <p>
                Es el proveedor habitual de {productos(bajaPendiente.total_productos)}:{' '}
                {bajaPendiente.total_productos === 1 ? 'quedará' : 'quedarán'} sin proveedor y en la
                sugerencia de compra se {bajaPendiente.total_productos === 1 ? 'verá' : 'verán'} bajo
                «Sin proveedor» hasta que les asigne otro.
              </p>
            )}
            <p>
              Sus pedidos y compras anteriores se conservan. La baja no se puede deshacer desde el
              sistema.
            </p>
          </>
        )}
      </Confirmacion>
    </div>
  );
}

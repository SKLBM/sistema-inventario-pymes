import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Aviso,
  Boton,
  Cargando,
  Campo,
  Confirmacion,
  Entrada,
  Etiqueta,
  Seleccion,
  Tarjeta,
  Vacio,
  fechaHora,
} from '../components/ui.jsx';

const FORMULARIO_VACIO = { nombre: '', email: '', password: '', rol: 'ENCARGADO' };

/**
 * Vista Gestión de Usuarios (sección 5.5 del portafolio).
 * Accesible solo para el rol administrador; el backend vuelve a comprobarlo en
 * cada endpoint (PC2) y registra las altas, bajas y cambios de rol en la
 * bitácora que se muestra al final de la pantalla.
 */
export default function Usuarios() {
  const { usuario: usuarioActual } = useAuth();

  const [usuarios, setUsuarios] = useState(null);
  const [bitacora, setBitacora] = useState([]);
  const [formulario, setFormulario] = useState(FORMULARIO_VACIO);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState(null);
  const [mensaje, setMensaje] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(() => {
    api
      .listarUsuarios()
      .then(({ datos }) => setUsuarios(datos))
      .catch((fallo) => setError(fallo.message));
    api
      .bitacora({ limite: 25 })
      .then(({ datos }) => setBitacora(datos))
      .catch(() => {});
  }, []);

  useEffect(cargar, [cargar]);

  const actualizar = (campo) => (evento) => {
    setFormulario((previo) => ({ ...previo, [campo]: evento.target.value }));
    setErrores((previo) => ({ ...previo, [campo]: undefined }));
  };

  async function enviar(evento) {
    evento.preventDefault();
    setError(null);
    setMensaje(null);
    setErrores({});
    setEnviando(true);
    try {
      await api.crearUsuario({
        nombre: formulario.nombre.trim(),
        email: formulario.email.trim(),
        password: formulario.password,
        rol: formulario.rol,
      });
      setMensaje(`Usuario ${formulario.email} creado correctamente.`);
      setFormulario(FORMULARIO_VACIO);
      setMostrarFormulario(false);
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

  // Cambio de rol o desactivación pendiente de confirmar: { accion: 'rol' | 'baja', usuario }.
  const [pendiente, setPendiente] = useState(null);
  const [procesando, setProcesando] = useState(false);

  async function confirmarPendiente() {
    const { accion, usuario } = pendiente;
    setError(null);
    setMensaje(null);
    setProcesando(true);
    try {
      if (accion === 'rol') {
        const nuevoRol = usuario.rol === 'ADMINISTRADOR' ? 'ENCARGADO' : 'ADMINISTRADOR';
        await api.actualizarUsuario(usuario.id_usuario, { rol: nuevoRol });
        setMensaje(`${usuario.nombre} ahora tiene el rol ${nuevoRol.toLowerCase()}.`);
      } else {
        await api.desactivarUsuario(usuario.id_usuario);
        setMensaje(`La cuenta de ${usuario.nombre} fue desactivada.`);
      }
      cargar();
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setProcesando(false);
      setPendiente(null);
    }
  }

  const aAdministrador = pendiente?.usuario.rol !== 'ADMINISTRADOR';

  // Debe quedar al menos un administrador activo (el backend también lo exige).
  const administradoresActivos = (usuarios || []).filter(
    (u) => u.rol === 'ADMINISTRADOR' && u.activo
  ).length;
  const esUltimoAdministrador = (u) =>
    u.rol === 'ADMINISTRADOR' && u.activo && administradoresActivos === 1;
  const MOTIVO_ULTIMO_ADMINISTRADOR =
    'Es el único administrador activo. Dé el rol de administrador a otro usuario antes.';

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Gestión de usuarios</h1>
          <p className="text-sm text-slate-500">
            Alta, baja y asignación de roles. Solo disponible para el administrador.
          </p>
        </div>
        <Boton onClick={() => setMostrarFormulario((v) => !v)}>
          {mostrarFormulario ? 'Cancelar' : 'Nuevo usuario'}
        </Boton>
      </header>

      {error && <Aviso tipo="error" onCerrar={() => setError(null)}>{error}</Aviso>}
      {mensaje && <Aviso tipo="exito" onCerrar={() => setMensaje(null)}>{mensaje}</Aviso>}

      {mostrarFormulario && (
        <Tarjeta titulo="Nuevo usuario">
          <form onSubmit={enviar} className="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Nombre completo" id="nombreUsuario" error={errores.nombre}>
              <Entrada
                id="nombreUsuario"
                required
                value={formulario.nombre}
                onChange={actualizar('nombre')}
              />
            </Campo>
            <Campo etiqueta="Correo electrónico" id="emailUsuario" error={errores.email}>
              <Entrada
                id="emailUsuario"
                type="email"
                required
                value={formulario.email}
                onChange={actualizar('email')}
              />
            </Campo>
            <Campo
              etiqueta="Contraseña"
              id="passwordUsuario"
              error={errores.password}
              ayuda="Mínimo 8 caracteres."
            >
              <Entrada
                id="passwordUsuario"
                type="password"
                required
                autoComplete="new-password"
                value={formulario.password}
                onChange={actualizar('password')}
              />
            </Campo>
            <Campo etiqueta="Rol" id="rolUsuario" error={errores.rol}>
              <Seleccion id="rolUsuario" value={formulario.rol} onChange={actualizar('rol')}>
                <option value="ENCARGADO">Encargado de inventario</option>
                <option value="ADMINISTRADOR">Administrador</option>
              </Seleccion>
            </Campo>
            <div className="sm:col-span-2">
              <Boton tipo="submit" disabled={enviando}>
                {enviando ? 'Creando...' : 'Crear usuario'}
              </Boton>
            </div>
          </form>
        </Tarjeta>
      )}

      <Tarjeta titulo="Usuarios registrados">
        {!usuarios ? (
          <Cargando />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4 font-medium">Nombre</th>
                  <th className="py-2 pr-4 font-medium">Correo</th>
                  <th className="py-2 pr-4 font-medium">Rol</th>
                  <th className="py-2 pr-4 font-medium">Estado</th>
                  <th className="py-2 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usuarios.map((u) => (
                  <tr key={u.id_usuario} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-medium text-slate-800">
                      {u.nombre}
                      {u.id_usuario === usuarioActual?.id && (
                        <span className="ml-2 text-xs text-slate-400">(usted)</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-500">{u.email}</td>
                    <td className="py-2.5 pr-4">
                      <Etiqueta tono={u.rol === 'ADMINISTRADOR' ? 'alerta' : 'neutro'}>
                        {u.rol === 'ADMINISTRADOR' ? 'Administrador' : 'Encargado'}
                      </Etiqueta>
                    </td>
                    <td className="py-2.5 pr-4">
                      {u.activo ? (
                        <span className="text-emerald-600">Activo</span>
                      ) : (
                        <span className="text-slate-400">Desactivado</span>
                      )}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex gap-2">
                        {/* El title va en un span: un botón deshabilitado no siempre muestra el suyo. */}
                        <span title={esUltimoAdministrador(u) ? MOTIVO_ULTIMO_ADMINISTRADOR : undefined}>
                          <Boton
                            variante="secundario"
                            tamano="chico"
                            disabled={esUltimoAdministrador(u)}
                            onClick={() => setPendiente({ accion: 'rol', usuario: u })}
                            aria-label={`Cambiar el rol de ${u.nombre}`}
                          >
                            Cambiar rol
                          </Boton>
                        </span>
                        {u.activo && u.id_usuario !== usuarioActual?.id && (
                          <span
                            title={esUltimoAdministrador(u) ? MOTIVO_ULTIMO_ADMINISTRADOR : undefined}
                          >
                            <Boton
                              variante="peligroSuave"
                              tamano="chico"
                              disabled={esUltimoAdministrador(u)}
                              onClick={() => setPendiente({ accion: 'baja', usuario: u })}
                              aria-label={`Desactivar a ${u.nombre}`}
                            >
                              Desactivar
                            </Boton>
                          </span>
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

      <Tarjeta titulo="Bitácora de accesos y operaciones">
        {bitacora.length === 0 ? (
          <Vacio mensaje="Sin registros en la bitácora." />
        ) : (
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4 font-medium">Fecha</th>
                  <th className="py-2 pr-4 font-medium">Evento</th>
                  <th className="py-2 pr-4 font-medium">Resultado</th>
                  <th className="py-2 pr-4 font-medium">Usuario</th>
                  <th className="py-2 font-medium">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bitacora.map((r) => (
                  <tr key={r.id_auditoria}>
                    <td className="py-2 pr-4 whitespace-nowrap text-slate-500">
                      {fechaHora(r.fecha)}
                    </td>
                    <td className="py-2 pr-4 font-mono text-xs text-slate-600">{r.evento}</td>
                    <td className="py-2 pr-4">
                      <Etiqueta
                        tono={
                          r.resultado === 'EXITOSO'
                            ? 'entrada'
                            : r.resultado === 'FALLIDO'
                              ? 'salida'
                              : 'alerta'
                        }
                      >
                        {r.resultado}
                      </Etiqueta>
                    </td>
                    <td className="py-2 pr-4 text-slate-500">
                      {r.usuario || r.email_intento || '—'}
                    </td>
                    <td className="py-2 text-slate-500">{r.detalle || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>

      <Confirmacion
        abierta={Boolean(pendiente)}
        titulo={
          pendiente?.accion === 'baja'
            ? '¿Desactivar esta cuenta?'
            : aAdministrador
              ? '¿Dar rol de administrador?'
              : '¿Quitar el rol de administrador?'
        }
        textoConfirmar={
          procesando
            ? 'Guardando...'
            : pendiente?.accion === 'baja'
              ? 'Desactivar'
              : aAdministrador
                ? 'Hacer administrador'
                : 'Cambiar a encargado'
        }
        varianteConfirmar={pendiente?.accion === 'baja' ? 'peligro' : 'primario'}
        onConfirmar={confirmarPendiente}
        onCancelar={() => setPendiente(null)}
        ocupado={procesando}
      >
        {pendiente?.accion === 'baja' && (
          <p>
            <strong className="text-slate-900">{pendiente.usuario.nombre}</strong> (
            {pendiente.usuario.email}) no podrá volver a iniciar sesión. Su historial se conserva.
          </p>
        )}
        {pendiente?.accion === 'rol' && (
          <>
            <p>
              <strong className="text-slate-900">{pendiente.usuario.nombre}</strong>{' '}
              {aAdministrador
                ? 'podrá gestionar usuarios, crear categorías y dar de baja productos y proveedores.'
                : 'pasará a encargado y dejará de poder gestionar usuarios, crear categorías y dar de baja productos y proveedores.'}
            </p>
            <p>El cambio rige desde su próximo inicio de sesión.</p>
          </>
        )}
      </Confirmacion>
    </div>
  );
}

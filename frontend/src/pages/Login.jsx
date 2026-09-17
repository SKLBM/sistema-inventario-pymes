import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Aviso, Boton, Campo, Entrada } from '../components/ui.jsx';

/**
 * Vista Login (sección 5.5 del portafolio).
 * Formulario de acceso con usuario y contraseña; la redirección según rol la
 * resuelve el enrutador una vez establecida la sesión.
 */
export default function Login() {
  const { iniciarSesion } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      await iniciarSesion(email.trim(), password);
    } catch (fallo) {
      setError(fallo.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-semibold text-slate-900">Gestión de Inventario</h1>
          <p className="mt-1 text-sm text-slate-500">Ingrese con sus credenciales para continuar</p>
        </div>

        <form
          onSubmit={enviar}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          {error && <Aviso tipo="error">{error}</Aviso>}

          <Campo etiqueta="Correo electrónico" id="email">
            <Entrada
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@comercio.cl"
            />
          </Campo>

          <Campo etiqueta="Contraseña" id="password">
            <Entrada
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </Campo>

          <Boton tipo="submit" className="w-full" disabled={enviando}>
            {enviando ? 'Verificando...' : 'Iniciar sesión'}
          </Boton>
        </form>

        <p className="mt-4 text-center text-xs text-slate-500">
          Usuarios de prueba: admin@comercio.cl / encargado@comercio.cl
        </p>
      </div>
    </div>
  );
}

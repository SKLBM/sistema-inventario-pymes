/**
 * Componentes de interfaz reutilizables.
 * Mantienen un estilo consistente en todas las vistas y aplican los criterios
 * de accesibilidad básica comprometidos en el plan de calidad (sección 8.8):
 * etiquetas asociadas a los campos, contraste suficiente y foco visible.
 */

import { useEffect, useId, useRef } from 'react';

export function Tarjeta({ titulo, accion, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>
      {(titulo || accion) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          {titulo && <h2 className="text-sm font-semibold text-slate-700">{titulo}</h2>}
          {accion}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Indicador({ etiqueta, valor, detalle, tono = 'neutro' }) {
  const tonos = {
    neutro: 'text-slate-900',
    alerta: 'text-amber-600',
    critico: 'text-red-600',
    exito: 'text-emerald-600',
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{etiqueta}</p>
      <p className={`mt-2 text-3xl font-semibold tabular-nums ${tonos[tono]}`}>{valor}</p>
      {detalle && <p className="mt-1 text-xs text-slate-500">{detalle}</p>}
    </div>
  );
}

const VARIANTES_BOTON = {
  primario: 'bg-blue-600 text-white hover:bg-blue-700 focus-visible:outline-blue-600',
  secundario:
    'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 focus-visible:outline-slate-500',
  peligro: 'bg-red-600 text-white hover:bg-red-700 focus-visible:outline-red-600',
  // Acción destructiva que no debe llamar la atención antes de tiempo (filas de tablas).
  peligroSuave:
    'bg-white text-red-700 border border-red-200 hover:bg-red-50 hover:border-red-300 focus-visible:outline-red-600',
  exito: 'bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:outline-emerald-600',
};

const TAMANOS_BOTON = {
  normal: 'rounded-lg px-4 py-2 text-sm',
  // Para las acciones de cada fila de una tabla.
  chico: 'rounded-md px-2.5 py-1 text-xs',
};

/** Clases de un botón, para dar el mismo aspecto a un <Link> de navegación. */
export function claseBoton({ variante = 'primario', tamano = 'normal' } = {}) {
  return `inline-flex items-center justify-center gap-2 font-medium transition
    focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2
    disabled:cursor-not-allowed disabled:opacity-50 ${TAMANOS_BOTON[tamano]} ${VARIANTES_BOTON[variante]}`;
}

export function Boton({
  children,
  variante = 'primario',
  tamano = 'normal',
  tipo = 'button',
  className = '',
  ...props
}) {
  return (
    <button type={tipo} className={`${claseBoton({ variante, tamano })} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Campo({ etiqueta, id, error, ayuda, children }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {etiqueta}
      </label>
      {children}
      {ayuda && !error && <p className="text-xs text-slate-500">{ayuda}</p>}
      {error && (
        <p className="text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const claseControl =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm ' +
  'placeholder:text-slate-400 focus:border-blue-500 focus:outline focus:outline-2 focus:outline-blue-500/30 ' +
  'disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-500 disabled:shadow-none';

export function Entrada({ className = '', ...props }) {
  return <input className={`${claseControl} ${className}`} {...props} />;
}

export function Seleccion({ className = '', children, ...props }) {
  return (
    <select className={`${claseControl} ${className}`} {...props}>
      {children}
    </select>
  );
}

export function AreaTexto({ className = '', ...props }) {
  return <textarea className={`${claseControl} ${className}`} rows={3} {...props} />;
}

export function Aviso({ tipo = 'info', children, onCerrar }) {
  if (!children) return null;
  const tipos = {
    info: 'bg-blue-50 text-blue-800 border-blue-200',
    exito: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    alerta: 'bg-amber-50 text-amber-900 border-amber-200',
    error: 'bg-red-50 text-red-800 border-red-200',
  };
  return (
    <div
      role={tipo === 'error' ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${tipos[tipo]}`}
    >
      <div className="space-y-1">{children}</div>
      {onCerrar && (
        <button
          type="button"
          onClick={onCerrar}
          aria-label="Cerrar mensaje"
          className="shrink-0 rounded px-1 text-lg leading-none opacity-60 hover:opacity-100"
        >
          ×
        </button>
      )}
    </div>
  );
}

/**
 * Diálogo de confirmación para acciones delicadas. Usa <dialog> nativo, que
 * bloquea el resto de la página, retiene el foco y se cierra con Esc. El foco
 * inicial queda en "Cancelar", para que un Enter apresurado no confirme.
 */
export function Confirmacion({
  abierta,
  titulo,
  children,
  textoConfirmar,
  varianteConfirmar = 'peligro',
  onConfirmar,
  onCancelar,
  ocupado = false,
  confirmarDeshabilitado = false,
  amplio = false,
}) {
  const dialogo = useRef(null);
  const cancelar = useRef(null);
  const idTitulo = useId();

  useEffect(() => {
    const elemento = dialogo.current;
    if (abierta && !elemento.open) {
      elemento.showModal();
      // showModal() enfocaría el primer control del contenido (p. ej. una casilla).
      cancelar.current?.focus();
    }
    if (!abierta && elemento.open) elemento.close();
  }, [abierta]);

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={idTitulo}
      // Esc dispara "cancel": se avisa al padre en vez de cerrar por fuera de su estado.
      onCancel={(evento) => {
        evento.preventDefault();
        if (!ocupado) onCancelar();
      }}
      className={`m-auto w-[calc(100%-2rem)] ${amplio ? 'max-w-xl' : 'max-w-md'} rounded-xl border border-slate-200 bg-white shadow-xl backdrop:bg-slate-900/40`}
    >
      <div className="space-y-2 p-5">
        <h2 id={idTitulo} className="text-base font-semibold text-slate-900">
          {titulo}
        </h2>
        <div className="space-y-2 text-sm text-slate-600">{children}</div>
      </div>
      <div className="flex justify-end gap-3 rounded-b-xl border-t border-slate-100 bg-slate-50 px-5 py-3">
        <Boton ref={cancelar} variante="secundario" onClick={onCancelar} disabled={ocupado}>
          Cancelar
        </Boton>
        <Boton
          variante={varianteConfirmar}
          onClick={onConfirmar}
          disabled={ocupado || confirmarDeshabilitado}
        >
          {textoConfirmar}
        </Boton>
      </div>
    </dialog>
  );
}

/** Etiqueta de estado. Con `ayuda`, el texto aparece al pasar el mouse. */
export function Etiqueta({ children, tono = 'neutro', ayuda }) {
  const tonos = {
    neutro: 'bg-slate-100 text-slate-700',
    entrada: 'bg-emerald-100 text-emerald-800',
    salida: 'bg-rose-100 text-rose-800',
    alerta: 'bg-amber-100 text-amber-800',
    critico: 'bg-red-100 text-red-800',
  };
  return (
    <span
      title={ayuda}
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${ayuda ? 'cursor-help' : ''} ${tonos[tono]}`}
    >
      {children}
    </span>
  );
}

export function Vacio({ mensaje }) {
  return <p className="py-8 text-center text-sm text-slate-500">{mensaje}</p>;
}

export function Cargando({ mensaje = 'Cargando...' }) {
  return <p className="py-8 text-center text-sm text-slate-500">{mensaje}</p>;
}

/** Formato de moneda chilena, sin decimales. */
export const clp = (valor) =>
  new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 })
    .format(Number(valor) || 0);

/** Fecha y hora en formato local chileno. */
export const fechaHora = (valor) =>
  new Date(valor).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });

/** Número con decimales fijos y coma decimal (3,0); "—" si no hay valor. */
export const decimal = (valor, digitos = 1) =>
  valor === null || valor === undefined
    ? '—'
    : new Intl.NumberFormat('es-CL', {
        minimumFractionDigits: digitos,
        maximumFractionDigits: digitos,
      }).format(valor);

/** Número entero con separador de miles chileno; "—" si no hay valor. */
export const entero = (valor) =>
  valor === null || valor === undefined
    ? '—'
    : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 }).format(valor);

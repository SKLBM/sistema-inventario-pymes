import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import {
  Aviso,
  Boton,
  Cargando,
  Campo,
  Entrada,
  Etiqueta,
  Indicador,
  Seleccion,
  Tarjeta,
  Vacio,
  clp,
  fechaHora,
} from '../components/ui.jsx';

// Fecha AAAA-MM-DD en hora de Chile, que es como el backend cuenta los días. Con
// toISOString() saldría en UTC y, de noche, ya sería el día siguiente.
const formatoDiaChile = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' });

/** Fecha de hace N días en formato AAAA-MM-DD, en hora de Chile. */
const haceDias = (dias) => {
  const fecha = new Date();
  fecha.setDate(fecha.getDate() - dias);
  return formatoDiaChile.format(fecha);
};

const hoy = () => haceDias(0);

/**
 * Vista Reportes (sección 5.5 del portafolio).
 * Filtros por fecha, categoría y tipo, con exportación de los movimientos a CSV
 * para su revisión fuera del sistema.
 */
export default function Reportes() {
  const [filtros, setFiltros] = useState({
    desde: haceDias(30),
    hasta: hoy(),
    idCategoria: '',
    tipo: '',
  });
  const [categorias, setCategorias] = useState([]);
  const [reporte, setReporte] = useState(null);
  const [inventario, setInventario] = useState([]);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    api
      .listarCategorias()
      .then(({ datos }) => setCategorias(datos))
      .catch(() => {});
    api
      .reporteInventario()
      .then(({ datos }) => setInventario(datos))
      .catch(() => {});
  }, []);

  // El reporte sigue a los filtros: se regenera al cambiar cualquiera, con una
  // breve espera. Se guarda junto a los filtros con que se pidió, para que el
  // CSV lleve siempre las fechas de lo que se ve. Si los filtros cambian antes
  // de que llegue la respuesta, esa respuesta se descarta.
  useEffect(() => {
    let vigente = true;
    const temporizador = setTimeout(async () => {
      setError(null);
      setCargando(true);
      try {
        const { datos } = await api.reporteMovimientos({
          desde: filtros.desde || null,
          hasta: filtros.hasta || null,
          idCategoria: filtros.idCategoria || null,
          tipo: filtros.tipo || null,
        });
        if (vigente) setReporte({ ...datos, filtros });
      } catch (fallo) {
        if (vigente) setError(fallo.message);
      } finally {
        if (vigente) setCargando(false);
      }
    }, 250);
    return () => {
      vigente = false;
      clearTimeout(temporizador);
    };
  }, [filtros]);

  /** Exporta el reporte a CSV separado por punto y coma (formato de Excel en Chile). */
  function exportarCsv() {
    if (!reporte || reporte.movimientos.length === 0) return;

    const encabezados = [
      'Fecha',
      'SKU',
      'Producto',
      'Categoría',
      'Tipo',
      'Motivo',
      'Cantidad',
      'Stock resultante',
      'Usuario',
      'Proveedor',
    ];
    const filas = reporte.movimientos.map((m) => [
      fechaHora(m.fecha),
      m.sku,
      m.producto,
      m.categoria || '',
      m.tipo,
      m.motivo || '',
      m.cantidad,
      m.stock_resultante,
      m.usuario,
      m.proveedor || '',
    ]);

    const escapar = (valor) => `"${String(valor).replace(/"/g, '""')}"`;
    const contenido = [encabezados, ...filas].map((fila) => fila.map(escapar).join(';')).join('\n');

    // El BOM asegura que Excel interprete correctamente los acentos.
    const blob = new Blob([`﻿${contenido}`], { type: 'text/csv;charset=utf-8;' });
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(blob);
    const { desde, hasta } = reporte.filtros;
    enlace.download = `movimientos_${desde || 'inicio'}_a_${hasta || 'hoy'}.csv`;
    enlace.click();
    URL.revokeObjectURL(enlace.href);
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold text-slate-900">Reportes de inventario</h1>
        <p className="text-sm text-slate-500">Movimientos por período y estado valorizado del stock.</p>
      </header>

      {error && <Aviso tipo="error" onCerrar={() => setError(null)}>{error}</Aviso>}

      <Tarjeta
        titulo="Filtros del reporte"
        accion={
          cargando && (
            <span className="text-xs text-slate-500" role="status">
              Actualizando...
            </span>
          )
        }
      >
        <div className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Campo etiqueta="Desde" id="desde">
            <Entrada
              id="desde"
              type="date"
              value={filtros.desde}
              onChange={(e) => setFiltros((f) => ({ ...f, desde: e.target.value }))}
            />
          </Campo>
          <Campo etiqueta="Hasta" id="hasta">
            <Entrada
              id="hasta"
              type="date"
              value={filtros.hasta}
              onChange={(e) => setFiltros((f) => ({ ...f, hasta: e.target.value }))}
            />
          </Campo>
          <Campo etiqueta="Categoría" id="categoriaReporte">
            <Seleccion
              id="categoriaReporte"
              value={filtros.idCategoria}
              onChange={(e) => setFiltros((f) => ({ ...f, idCategoria: e.target.value }))}
            >
              <option value="">Todas</option>
              {categorias.map((c) => (
                <option key={c.id_categoria} value={c.id_categoria}>
                  {c.nombre}
                </option>
              ))}
            </Seleccion>
          </Campo>
          <Campo etiqueta="Tipo" id="tipoReporte">
            <Seleccion
              id="tipoReporte"
              value={filtros.tipo}
              onChange={(e) => setFiltros((f) => ({ ...f, tipo: e.target.value }))}
            >
              <option value="">Ingresos y retiros</option>
              <option value="ENTRADA">Solo ingresos</option>
              <option value="SALIDA">Solo retiros</option>
            </Seleccion>
          </Campo>
          <div className="flex gap-2">
            <Boton variante="secundario" onClick={exportarCsv} disabled={!reporte?.totalRegistros}>
              Exportar CSV
            </Boton>
          </div>
        </div>
      </Tarjeta>

      {reporte && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Indicador etiqueta="Movimientos en el período" valor={reporte.totalRegistros} />
          <Indicador
            etiqueta="Unidades ingresadas"
            valor={reporte.totales.unidadesIngresadas}
            tono="exito"
          />
          <Indicador
            etiqueta="Unidades retiradas"
            valor={reporte.totales.unidadesRetiradas}
            tono="critico"
          />
        </div>
      )}

      <Tarjeta titulo="Detalle de movimientos">
        {cargando ? (
          <Cargando mensaje="Generando el reporte..." />
        ) : !reporte || reporte.movimientos.length === 0 ? (
          <Vacio mensaje="No hay movimientos en el período seleccionado." />
        ) : (
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4 font-medium">Fecha</th>
                  <th className="py-2 pr-4 font-medium">Producto</th>
                  <th className="py-2 pr-4 font-medium">Tipo</th>
                  <th className="py-2 pr-4 font-medium">Motivo</th>
                  <th className="py-2 pr-4 text-right font-medium">Cantidad</th>
                  <th className="py-2 pr-4 text-right font-medium">Stock</th>
                  <th className="py-2 font-medium">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reporte.movimientos.map((m) => (
                  <tr key={m.id_movimiento} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 whitespace-nowrap text-slate-500">
                      {fechaHora(m.fecha)}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="font-medium text-slate-800">{m.producto}</span>
                      <span className="ml-2 font-mono text-xs text-slate-400">{m.sku}</span>
                    </td>
                    <td className="py-2.5 pr-4">
                      <Etiqueta tono={m.tipo === 'ENTRADA' ? 'entrada' : 'salida'}>
                        {m.tipo === 'ENTRADA' ? 'Ingreso' : 'Retiro'}
                      </Etiqueta>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-500">{m.motivo || '—'}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{m.cantidad}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums text-slate-500">
                      {m.stock_resultante}
                    </td>
                    <td className="py-2.5 text-slate-500">{m.usuario}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>

      <Tarjeta titulo="Inventario valorizado por categoría">
        {inventario.length === 0 ? (
          <Vacio mensaje="Sin datos de inventario." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4 font-medium">Categoría</th>
                  <th className="py-2 pr-4 text-right font-medium">Productos</th>
                  <th className="py-2 pr-4 text-right font-medium">Unidades</th>
                  <th className="py-2 pr-4 text-right font-medium">Valorizado</th>
                  <th className="py-2 text-right font-medium">Críticos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inventario.map((fila) => (
                  <tr key={fila.categoria}>
                    <td className="py-2.5 pr-4 font-medium text-slate-800">{fila.categoria}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{fila.productos}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{fila.unidades}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{clp(fila.valorizado)}</td>
                    <td className="py-2.5 text-right tabular-nums">
                      {fila.criticos > 0 ? (
                        <span className="font-semibold text-red-600">{fila.criticos}</span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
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

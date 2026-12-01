import {
  ESTADO_LOTE_ETIQUETA,
  type EstadoLote,
  type FiltroReporte,
  METODO_PAGO_ETIQUETA,
  type MetodoPago,
  MOTIVO_MERMA_ETIQUETA,
  type MotivoMerma,
  type ReporteFiltros,
  type ReporteInfo,
  TIPO_MOVIMIENTO_ETIQUETA,
  type TipoMovimiento,
} from '@siga/shared';
import type { Queryable } from '../../db/client';
import { fmtMoney, sumaPorUnidad } from '../../lib/format';

export type Fila = Record<string, string | number | null>;

export interface ReporteDef extends ReporteInfo {
  /** Condición SQL por filtro; `?` se reemplaza por el parámetro. */
  condiciones: Partial<Record<FiltroReporte, string>>;
  /** Consulta con el marcador `{where}` (siempre empieza con WHERE/AND válido) y `{limit}`. */
  sql: string;
  totales?: (filas: Fila[]) => string[];
  /** Ajustes de presentación (etiquetas legibles). */
  transformar?: (f: Fila) => Fila;
}

const NOMBRE_PRODUCTOR = "trim(p.nombre || ' ' || coalesce(p.apellidos, ''))";
const NOMBRE_JORNALERO = "trim(jo.nombre || ' ' || coalesce(jo.apellidos, ''))";

export const REPORTES: ReporteDef[] = [
  {
    id: 'cosechas',
    grupo: 'Producción',
    titulo: 'Cosechas por fecha',
    descripcion: 'Detalle de cada cosecha registrada en el periodo.',
    filtros: ['desde', 'hasta', 'cultivoId', 'productorId'],
    columnas: [
      { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
      { clave: 'codigo', titulo: 'Código', tipo: 'texto' },
      { clave: 'productor', titulo: 'Productor', tipo: 'texto', ancho: 1.6 },
      { clave: 'cultivo', titulo: 'Cultivo', tipo: 'texto' },
      { clave: 'cantidad', titulo: 'Cantidad', tipo: 'numero' },
      { clave: 'unidad', titulo: 'Unidad', tipo: 'texto', ancho: 0.7 },
      { clave: 'lotes', titulo: 'Lotes', tipo: 'numero', ancho: 0.6 },
      { clave: 'registro', titulo: 'Registró', tipo: 'texto', ancho: 1.3 },
    ],
    condiciones: {
      desde: 'co.fecha >= ?',
      hasta: 'co.fecha <= ?',
      cultivoId: 'co.cultivo_id = ?',
      productorId: 'co.productor_id = ?',
    },
    sql: `SELECT co.fecha, co.codigo, ${NOMBRE_PRODUCTOR} AS productor, c.nombre AS cultivo, co.cantidad, co.unidad,
                 (SELECT count(*)::int FROM lotes l WHERE l.cosecha_id = co.id) AS lotes, u.nombre AS registro
            FROM cosechas co JOIN productores p ON p.id = co.productor_id JOIN cultivos c ON c.id = co.cultivo_id
            JOIN usuarios u ON u.id = co.registrado_por
           WHERE true {where} ORDER BY co.fecha, co.codigo {limit}`,
    totales: (f) => [`${f.length} cosecha(s)`, `Total cosechado: ${sumaPorUnidad(f)}`],
  },
  {
    id: 'cosechas-productor',
    grupo: 'Producción',
    titulo: 'Cosechas por productor',
    descripcion: 'Producción acumulada de cada productor y cultivo en el periodo.',
    filtros: ['desde', 'hasta', 'cultivoId', 'productorId'],
    columnas: [
      { clave: 'codigo', titulo: 'Código', tipo: 'texto', ancho: 0.8 },
      { clave: 'productor', titulo: 'Productor', tipo: 'texto', ancho: 1.8 },
      { clave: 'cultivo', titulo: 'Cultivo', tipo: 'texto' },
      { clave: 'cosechas', titulo: 'Cosechas', tipo: 'numero', ancho: 0.7 },
      { clave: 'cantidad', titulo: 'Cantidad', tipo: 'numero' },
      { clave: 'unidad', titulo: 'Unidad', tipo: 'texto', ancho: 0.7 },
      { clave: 'ultima', titulo: 'Última cosecha', tipo: 'fecha' },
    ],
    condiciones: {
      desde: 'co.fecha >= ?',
      hasta: 'co.fecha <= ?',
      cultivoId: 'co.cultivo_id = ?',
      productorId: 'co.productor_id = ?',
    },
    sql: `SELECT p.codigo, ${NOMBRE_PRODUCTOR} AS productor, c.nombre AS cultivo, count(*)::int AS cosechas,
                 sum(co.cantidad) AS cantidad, co.unidad, max(co.fecha) AS ultima
            FROM cosechas co JOIN productores p ON p.id = co.productor_id JOIN cultivos c ON c.id = co.cultivo_id
           WHERE true {where}
           GROUP BY p.id, p.codigo, p.nombre, p.apellidos, c.nombre, co.unidad
           ORDER BY productor, cultivo {limit}`,
    totales: (f) => [`${new Set(f.map((x) => x.codigo)).size} productor(es)`, `Total: ${sumaPorUnidad(f)}`],
  },
  {
    id: 'produccion-cultivo',
    grupo: 'Producción',
    titulo: 'Producción por cultivo',
    descripcion: 'Total cosechado por cultivo y unidad de medida.',
    filtros: ['desde', 'hasta', 'cultivoId', 'productorId'],
    columnas: [
      { clave: 'cultivo', titulo: 'Cultivo', tipo: 'texto', ancho: 1.4 },
      { clave: 'productores', titulo: 'Productores', tipo: 'numero' },
      { clave: 'cosechas', titulo: 'Cosechas', tipo: 'numero' },
      { clave: 'cantidad', titulo: 'Cantidad', tipo: 'numero' },
      { clave: 'unidad', titulo: 'Unidad', tipo: 'texto' },
      { clave: 'promedio', titulo: 'Promedio por cosecha', tipo: 'numero' },
    ],
    condiciones: {
      desde: 'co.fecha >= ?',
      hasta: 'co.fecha <= ?',
      cultivoId: 'co.cultivo_id = ?',
      productorId: 'co.productor_id = ?',
    },
    sql: `SELECT c.nombre AS cultivo, count(DISTINCT co.productor_id)::int AS productores, count(*)::int AS cosechas,
                 sum(co.cantidad) AS cantidad, co.unidad, round(avg(co.cantidad), 3) AS promedio
            FROM cosechas co JOIN cultivos c ON c.id = co.cultivo_id
           WHERE true {where} GROUP BY c.nombre, co.unidad ORDER BY c.nombre {limit}`,
    totales: (f) => [`Total: ${sumaPorUnidad(f)}`],
  },
  {
    id: 'inventario-bodega',
    grupo: 'Inventario',
    titulo: 'Inventario por bodega',
    descripcion: 'Existencias actuales por bodega y lote (fotografía al momento de generar el reporte).',
    filtros: ['bodegaId', 'cultivoId', 'productorId'],
    columnas: [
      { clave: 'bodega', titulo: 'Bodega', tipo: 'texto', ancho: 1.3 },
      { clave: 'lote', titulo: 'Lote', tipo: 'texto', ancho: 1.2 },
      { clave: 'cultivo', titulo: 'Cultivo', tipo: 'texto' },
      { clave: 'productor', titulo: 'Productor', tipo: 'texto', ancho: 1.5 },
      { clave: 'estado', titulo: 'Estado', tipo: 'texto', ancho: 1.2 },
      { clave: 'cantidad', titulo: 'Existencia', tipo: 'numero' },
      { clave: 'unidad', titulo: 'Unidad', tipo: 'texto', ancho: 0.7 },
    ],
    condiciones: {
      bodegaId: 'i.bodega_id = ?',
      cultivoId: 'co.cultivo_id = ?',
      productorId: 'co.productor_id = ?',
    },
    sql: `SELECT b.nombre AS bodega, l.codigo AS lote, c.nombre AS cultivo, ${NOMBRE_PRODUCTOR} AS productor,
                 l.estado, i.cantidad, l.unidad
            FROM inventario i JOIN bodegas b ON b.id = i.bodega_id JOIN lotes l ON l.id = i.lote_id
            JOIN cosechas co ON co.id = l.cosecha_id JOIN cultivos c ON c.id = co.cultivo_id
            JOIN productores p ON p.id = co.productor_id
           WHERE i.cantidad > 0 {where} ORDER BY b.nombre, c.nombre, l.codigo {limit}`,
    transformar: (f) => ({ ...f, estado: ESTADO_LOTE_ETIQUETA[f.estado as EstadoLote] ?? f.estado }),
    totales: (f) => {
      const porBodega = new Map<string, Fila[]>();
      for (const x of f) porBodega.set(String(x.bodega), [...(porBodega.get(String(x.bodega)) ?? []), x]);
      return [
        `${f.length} lote(s) con existencia · total ${sumaPorUnidad(f)}`,
        ...[...porBodega.entries()].map(([b, xs]) => `${b}: ${sumaPorUnidad(xs)}`),
      ];
    },
  },
  {
    id: 'movimientos',
    grupo: 'Inventario',
    titulo: 'Entradas y salidas',
    descripcion: 'Movimientos de inventario del periodo: entradas, salidas, transferencias, mermas y ajustes.',
    filtros: ['desde', 'hasta', 'bodegaId', 'cultivoId'],
    columnas: [
      { clave: 'fecha', titulo: 'Fecha', tipo: 'fechahora', ancho: 1.2 },
      { clave: 'tipo', titulo: 'Tipo', tipo: 'texto', ancho: 0.9 },
      { clave: 'lote', titulo: 'Lote', tipo: 'texto', ancho: 1.2 },
      { clave: 'cultivo', titulo: 'Cultivo', tipo: 'texto' },
      { clave: 'origen', titulo: 'Origen', tipo: 'texto' },
      { clave: 'destino', titulo: 'Destino', tipo: 'texto', ancho: 1.2 },
      { clave: 'cantidad', titulo: 'Cantidad', tipo: 'numero' },
      { clave: 'unidad', titulo: 'Unidad', tipo: 'texto', ancho: 0.7 },
      { clave: 'usuario', titulo: 'Usuario', tipo: 'texto', ancho: 1.2 },
    ],
    condiciones: {
      desde: 'm.fecha >= ?::date',
      hasta: "m.fecha < (?::date + interval '1 day')",
      bodegaId: '(m.bodega_origen_id = ? OR m.bodega_destino_id = ?)',
      cultivoId: 'co.cultivo_id = ?',
    },
    sql: `SELECT m.fecha, m.tipo, l.codigo AS lote, c.nombre AS cultivo, bo.nombre AS origen,
                 COALESCE(bd.nombre, m.destino) AS destino, m.cantidad, l.unidad, u.nombre AS usuario
            FROM movimientos_inventario m JOIN lotes l ON l.id = m.lote_id JOIN cosechas co ON co.id = l.cosecha_id
            JOIN cultivos c ON c.id = co.cultivo_id LEFT JOIN bodegas bo ON bo.id = m.bodega_origen_id
            LEFT JOIN bodegas bd ON bd.id = m.bodega_destino_id JOIN usuarios u ON u.id = m.usuario_id
           WHERE true {where} ORDER BY m.fecha, m.id {limit}`,
    transformar: (f) => ({ ...f, tipo: TIPO_MOVIMIENTO_ETIQUETA[f.tipo as TipoMovimiento] ?? f.tipo }),
    totales: (f) => {
      const porTipo = new Map<string, Fila[]>();
      for (const x of f) porTipo.set(String(x.tipo), [...(porTipo.get(String(x.tipo)) ?? []), x]);
      return [`${f.length} movimiento(s)`, ...[...porTipo.entries()].map(([t, xs]) => `${t}: ${sumaPorUnidad(xs)}`)];
    },
  },
  {
    id: 'lotes',
    grupo: 'Inventario',
    titulo: 'Historial de lotes',
    descripcion: 'Lotes generados en el periodo con cantidad inicial, distribuida, perdida y disponible.',
    filtros: ['desde', 'hasta', 'cultivoId', 'productorId'],
    columnas: [
      { clave: 'lote', titulo: 'Lote', tipo: 'texto', ancho: 1.2 },
      { clave: 'creado', titulo: 'Generado', tipo: 'fecha' },
      { clave: 'productor', titulo: 'Productor', tipo: 'texto', ancho: 1.5 },
      { clave: 'cultivo', titulo: 'Cultivo', tipo: 'texto' },
      { clave: 'inicial', titulo: 'Inicial', tipo: 'numero' },
      { clave: 'salidas', titulo: 'Salidas', tipo: 'numero' },
      { clave: 'mermas', titulo: 'Mermas', tipo: 'numero' },
      { clave: 'disponible', titulo: 'Disponible', tipo: 'numero' },
      { clave: 'unidad', titulo: 'Unidad', tipo: 'texto', ancho: 0.7 },
      { clave: 'estado', titulo: 'Estado', tipo: 'texto', ancho: 1.3 },
    ],
    condiciones: {
      desde: 'l.created_at >= ?::date',
      hasta: "l.created_at < (?::date + interval '1 day')",
      cultivoId: 'co.cultivo_id = ?',
      productorId: 'co.productor_id = ?',
    },
    sql: `SELECT l.codigo AS lote, l.created_at::date AS creado, ${NOMBRE_PRODUCTOR} AS productor, c.nombre AS cultivo,
                 l.cantidad_inicial AS inicial,
                 COALESCE((SELECT sum(cantidad) FROM movimientos_inventario WHERE lote_id = l.id AND tipo = 'salida'), 0) AS salidas,
                 COALESCE((SELECT sum(cantidad) FROM movimientos_inventario WHERE lote_id = l.id AND tipo = 'merma'), 0) AS mermas,
                 COALESCE((SELECT sum(cantidad) FROM inventario WHERE lote_id = l.id), 0) AS disponible,
                 l.unidad, l.estado
            FROM lotes l JOIN cosechas co ON co.id = l.cosecha_id JOIN cultivos c ON c.id = co.cultivo_id
            JOIN productores p ON p.id = co.productor_id
           WHERE true {where} ORDER BY l.created_at, l.codigo {limit}`,
    transformar: (f) => ({ ...f, estado: ESTADO_LOTE_ETIQUETA[f.estado as EstadoLote] ?? f.estado }),
    totales: (f) => [
      `${f.length} lote(s)`,
      `Inicial: ${sumaPorUnidad(f, 'inicial')}`,
      `Salidas: ${sumaPorUnidad(f, 'salidas')}`,
      `Mermas: ${sumaPorUnidad(f, 'mermas')}`,
      `Disponible: ${sumaPorUnidad(f, 'disponible')}`,
    ],
  },
  {
    id: 'mermas',
    grupo: 'Inventario',
    titulo: 'Mermas y pérdidas',
    descripcion: 'Pérdidas registradas con motivo, lote, bodega y responsable.',
    filtros: ['desde', 'hasta', 'cultivoId', 'productorId', 'bodegaId'],
    columnas: [
      { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
      { clave: 'lote', titulo: 'Lote', tipo: 'texto', ancho: 1.2 },
      { clave: 'productor', titulo: 'Productor', tipo: 'texto', ancho: 1.4 },
      { clave: 'cultivo', titulo: 'Cultivo', tipo: 'texto' },
      { clave: 'bodega', titulo: 'Bodega', tipo: 'texto', ancho: 1.2 },
      { clave: 'motivo', titulo: 'Motivo', tipo: 'texto', ancho: 1.4 },
      { clave: 'cantidad', titulo: 'Cantidad', tipo: 'numero' },
      { clave: 'unidad', titulo: 'Unidad', tipo: 'texto', ancho: 0.7 },
      { clave: 'responsable', titulo: 'Responsable', tipo: 'texto', ancho: 1.2 },
    ],
    condiciones: {
      desde: 'm.fecha >= ?',
      hasta: 'm.fecha <= ?',
      cultivoId: 'co.cultivo_id = ?',
      productorId: 'co.productor_id = ?',
      bodegaId: 'm.bodega_id = ?',
    },
    sql: `SELECT m.fecha, l.codigo AS lote, ${NOMBRE_PRODUCTOR} AS productor, c.nombre AS cultivo, b.nombre AS bodega,
                 m.motivo, m.cantidad, l.unidad, u.nombre AS responsable
            FROM mermas m JOIN lotes l ON l.id = m.lote_id JOIN bodegas b ON b.id = m.bodega_id
            JOIN cosechas co ON co.id = l.cosecha_id JOIN cultivos c ON c.id = co.cultivo_id
            JOIN productores p ON p.id = co.productor_id JOIN usuarios u ON u.id = m.responsable_id
           WHERE true {where} ORDER BY m.fecha, m.created_at {limit}`,
    transformar: (f) => ({ ...f, motivo: MOTIVO_MERMA_ETIQUETA[f.motivo as MotivoMerma] ?? f.motivo }),
    totales: (f) => [`${f.length} registro(s)`, `Total perdido: ${sumaPorUnidad(f)}`],
  },
  {
    id: 'jornadas',
    grupo: 'Personal',
    titulo: 'Jornadas laborales',
    descripcion: 'Trabajo realizado por los jornaleros con tarifa e importe. Las anuladas no suman al total.',
    filtros: ['desde', 'hasta', 'jornaleroId'],
    columnas: [
      { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
      { clave: 'jornalero', titulo: 'Jornalero', tipo: 'texto', ancho: 1.6 },
      { clave: 'actividad', titulo: 'Actividad', tipo: 'texto', ancho: 1.4 },
      { clave: 'cultivo', titulo: 'Cultivo', tipo: 'texto', ancho: 0.8 },
      { clave: 'trabajo', titulo: 'Trabajo', tipo: 'texto', ancho: 1.1 },
      { clave: 'tarifa', titulo: 'Tarifa', tipo: 'dinero', ancho: 0.8 },
      { clave: 'importe', titulo: 'Importe', tipo: 'dinero', ancho: 0.9 },
      { clave: 'estado', titulo: 'Estado', tipo: 'texto', ancho: 0.8 },
    ],
    condiciones: { desde: 'j.fecha >= ?', hasta: 'j.fecha <= ?', jornaleroId: 'j.jornalero_id = ?' },
    sql: `SELECT j.fecha, ${NOMBRE_JORNALERO} AS jornalero, a.nombre AS actividad, c.nombre AS cultivo,
                 CASE WHEN a.tipo_pago = 'destajo' THEN trim(to_char(j.cantidad_trabajo, 'FM999G999G990D###') || ' ' || coalesce(a.unidad_trabajo, ''))
                      ELSE CASE WHEN j.hora_inicio IS NOT NULL AND j.hora_fin IS NOT NULL
                                THEN to_char(j.hora_inicio, 'HH24:MI') || '-' || to_char(j.hora_fin, 'HH24:MI') ELSE 'Jornada' END END AS trabajo,
                 j.tarifa_aplicada AS tarifa, j.importe, j.estado
            FROM jornadas j JOIN jornaleros jo ON jo.id = j.jornalero_id JOIN actividades a ON a.id = j.actividad_id
            LEFT JOIN cultivos c ON c.id = j.cultivo_id
           WHERE true {where} ORDER BY j.fecha, jornalero {limit}`,
    transformar: (f) => ({ ...f, estado: String(f.estado).charAt(0).toUpperCase() + String(f.estado).slice(1) }),
    totales: (f) => {
      const validas = f.filter((x) => x.estado !== 'Anulada');
      const suma = (xs: Fila[]) => xs.reduce((s, x) => s + Number(x.importe) * 100, 0) / 100;
      return [
        `${validas.length} jornada(s) válidas · total ${fmtMoney(suma(validas))}`,
        `Pendiente: ${fmtMoney(suma(validas.filter((x) => x.estado === 'Pendiente')))} · Pagado: ${fmtMoney(suma(validas.filter((x) => x.estado === 'Pagada')))}`,
      ];
    },
  },
  {
    id: 'pagos-pendientes',
    grupo: 'Personal',
    titulo: 'Pagos pendientes',
    descripcion: 'Importe pendiente de pago por jornalero (jornadas no pagadas ni anuladas).',
    filtros: ['hasta', 'jornaleroId'],
    columnas: [
      { clave: 'codigo', titulo: 'Código', tipo: 'texto', ancho: 0.8 },
      { clave: 'jornalero', titulo: 'Jornalero', tipo: 'texto', ancho: 2 },
      { clave: 'jornadas', titulo: 'Jornadas', tipo: 'numero', ancho: 0.8 },
      { clave: 'desde', titulo: 'Desde', tipo: 'fecha' },
      { clave: 'hasta', titulo: 'Hasta', tipo: 'fecha' },
      { clave: 'importe', titulo: 'Importe', tipo: 'dinero' },
    ],
    condiciones: { hasta: 'j.fecha <= ?', jornaleroId: 'j.jornalero_id = ?' },
    sql: `SELECT jo.codigo, ${NOMBRE_JORNALERO} AS jornalero, count(*)::int AS jornadas, min(j.fecha) AS desde,
                 max(j.fecha) AS hasta, sum(j.importe) AS importe
            FROM jornadas j JOIN jornaleros jo ON jo.id = j.jornalero_id
           WHERE j.estado = 'pendiente' {where}
           GROUP BY jo.id, jo.codigo, jo.nombre, jo.apellidos ORDER BY jornalero {limit}`,
    totales: (f) => [
      `${f.length} jornalero(s) · ${f.reduce((s, x) => s + Number(x.jornadas), 0)} jornada(s)`,
      `Total pendiente: ${fmtMoney(f.reduce((s, x) => s + Number(x.importe) * 100, 0) / 100)}`,
    ],
  },
  {
    id: 'pagos',
    grupo: 'Personal',
    titulo: 'Pagos realizados',
    descripcion: 'Pagos registrados en el periodo (por fecha de pago). Los anulados no suman al total.',
    filtros: ['desde', 'hasta', 'jornaleroId'],
    columnas: [
      { clave: 'folio', titulo: 'Folio', tipo: 'texto', ancho: 1.2 },
      { clave: 'fecha', titulo: 'Fecha de pago', tipo: 'fecha' },
      { clave: 'jornalero', titulo: 'Jornalero', tipo: 'texto', ancho: 1.6 },
      { clave: 'periodo', titulo: 'Periodo', tipo: 'texto', ancho: 1.5 },
      { clave: 'jornadas', titulo: 'Jornadas', tipo: 'numero', ancho: 0.7 },
      { clave: 'metodo', titulo: 'Método', tipo: 'texto', ancho: 0.9 },
      { clave: 'estado', titulo: 'Estado', tipo: 'texto', ancho: 0.9 },
      { clave: 'total', titulo: 'Total', tipo: 'dinero' },
    ],
    condiciones: { desde: 'pa.fecha_pago >= ?', hasta: 'pa.fecha_pago <= ?', jornaleroId: 'pa.jornalero_id = ?' },
    sql: `SELECT pa.folio, pa.fecha_pago AS fecha, ${NOMBRE_JORNALERO} AS jornalero,
                 to_char(pa.periodo_inicio, 'DD/MM/YYYY') || ' - ' || to_char(pa.periodo_fin, 'DD/MM/YYYY') AS periodo,
                 (SELECT count(*)::int FROM pago_detalle pd WHERE pd.pago_id = pa.id) AS jornadas,
                 pa.metodo, pa.estado, pa.total
            FROM pagos pa JOIN jornaleros jo ON jo.id = pa.jornalero_id
           WHERE true {where} ORDER BY pa.fecha_pago, pa.folio {limit}`,
    transformar: (f) => ({
      ...f,
      metodo: METODO_PAGO_ETIQUETA[f.metodo as MetodoPago] ?? f.metodo,
      estado: f.estado === 'anulado' ? 'Anulado' : 'Registrado',
    }),
    totales: (f) => {
      const validos = f.filter((x) => x.estado !== 'Anulado');
      return [
        `${validos.length} pago(s) registrados${f.length > validos.length ? ` · ${f.length - validos.length} anulado(s)` : ''}`,
        `Total pagado: ${fmtMoney(validos.reduce((s, x) => s + Number(x.total) * 100, 0) / 100)}`,
      ];
    },
  },
];

export const reportePorId = (id: string) => REPORTES.find((r) => r.id === id);

/** Información pública del reporte (sin SQL). */
export const info = ({ condiciones: _c, sql: _s, totales: _t, transformar: _x, ...r }: ReporteDef): ReporteInfo => r;

/**
 * Ejecuta el reporte con consultas parametrizadas. Sólo se aplican los filtros
 * que el reporte declara; los valores nunca se concatenan en el SQL.
 */
export async function ejecutar(q: Queryable, def: ReporteDef, filtros: ReporteFiltros, limite: number) {
  const params: unknown[] = [];
  const cond: string[] = [];
  for (const f of def.filtros) {
    const valor = filtros[f];
    const sql = def.condiciones[f];
    if (valor === undefined || !sql) continue;
    params.push(valor);
    cond.push(sql.replaceAll('?', `$${params.length}`));
  }
  params.push(limite + 1);
  const sql = def.sql
    .replace('{where}', cond.map((c) => `AND ${c}`).join(' '))
    .replace('{limit}', `LIMIT $${params.length}`);
  const { rows } = await q.query<Record<string, unknown>>(sql, params);
  const truncado = rows.length > limite;
  const filas = (truncado ? rows.slice(0, limite) : rows).map((r) => {
    const out: Fila = {};
    for (const [k, v] of Object.entries(r)) out[k] = v instanceof Date ? v.toISOString() : (v as Fila[string]);
    return def.transformar ? def.transformar(out) : out;
  });
  return { filas, truncado, totales: def.totales?.(filas) ?? [`${filas.length} registro(s)`] };
}

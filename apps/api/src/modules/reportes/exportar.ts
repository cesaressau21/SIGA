import type { ColumnaReporte, ReporteInfo } from '@siga/shared';
import { createRequire } from 'node:module';
import ExcelJS from 'exceljs';

import { fmtFecha, fmtMoney, fmtNum } from '../../lib/format';
import type { Fila } from './definiciones';

// pdfkit sólo expone su versión para Node (con fuentes estándar) vía require; el import ESM
// resuelve a la versión de navegador, que no trae las fuentes.
const PDFDocument = createRequire(import.meta.url)('pdfkit') as typeof import('pdfkit');

export interface DatosExportacion {
  reporte: ReporteInfo;
  filas: Fila[];
  totales: string[];
  filtros: string[];
  usuario: string;
  generado: Date;
  zonaHoraria: string;
  truncado: boolean;
}

const VERDE = '1F4D2B';
const fechaHora = (d: Date, tz: string) =>
  d.toLocaleString('es-MX', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Texto de una celda para PDF (y vista previa). */
export function textoCelda(col: ColumnaReporte, v: Fila[string] | undefined, tz: string): string {
  if (v === null || v === undefined || v === '') return '—';
  switch (col.tipo) {
    case 'numero':
      return fmtNum(Number(v));
    case 'dinero':
      return fmtMoney(Number(v));
    case 'fecha':
      return fmtFecha(String(v));
    case 'fechahora':
      return fechaHora(new Date(String(v)), tz);
    default:
      return String(v);
  }
}

const encabezado = (d: DatosExportacion) => [
  ...(d.filtros.length ? [`Filtros: ${d.filtros.join(' · ')}`] : ['Filtros: ninguno (todos los registros)']),
  `Generado el ${fechaHora(d.generado, d.zonaHoraria)} por ${d.usuario}`,
  ...(d.truncado ? ['AVISO: el reporte se limitó al máximo de filas permitido. Use filtros para acotarlo.'] : []),
];

// ───────────── Excel ─────────────
export async function aExcel(d: DatosExportacion): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SIGA';
  wb.created = d.generado;
  const ws = wb.addWorksheet(d.reporte.titulo.slice(0, 31), {
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const n = d.reporte.columnas.length;

  ws.addRow([`SIGA · ${d.reporte.titulo}`]).font = { bold: true, size: 14, color: { argb: `FF${VERDE}` } };
  ws.addRow([d.reporte.descripcion]).font = { italic: true, color: { argb: 'FF5F6B62' } };
  for (const linea of encabezado(d)) ws.addRow([linea]).font = { size: 9, color: { argb: 'FF5F6B62' } };
  ws.addRow([]);

  const header = ws.addRow(d.reporte.columnas.map((c) => c.titulo));
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${VERDE}` } };
    cell.alignment = { vertical: 'middle' };
  });
  const filaEncabezado = header.number;

  for (const f of d.filas) {
    const row = ws.addRow(
      d.reporte.columnas.map((c) => {
        const v = f[c.clave];
        if (v === null || v === undefined) return null;
        if (c.tipo === 'numero' || c.tipo === 'dinero') return Number(v);
        if (c.tipo === 'fecha') {
          const [y, m, day] = String(v).slice(0, 10).split('-').map(Number);
          return new Date(Date.UTC(y!, m! - 1, day!));
        }
        if (c.tipo === 'fechahora') return fechaHora(new Date(String(v)), d.zonaHoraria);
        return String(v);
      }),
    );
    d.reporte.columnas.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      if (c.tipo === 'numero') cell.numFmt = '#,##0.###';
      if (c.tipo === 'dinero') cell.numFmt = '"$"#,##0.00';
      if (c.tipo === 'fecha') cell.numFmt = 'dd/mm/yyyy';
    });
  }

  ws.addRow([]);
  for (const t of d.totales) ws.addRow([t]).font = { bold: true };

  d.reporte.columnas.forEach((c, i) => {
    ws.getColumn(i + 1).width = Math.round(14 * (c.ancho ?? 1));
  });
  ws.views = [{ state: 'frozen', ySplit: filaEncabezado }];
  if (d.filas.length) {
    ws.autoFilter = { from: { row: filaEncabezado, column: 1 }, to: { row: filaEncabezado + d.filas.length, column: n } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ───────────── PDF ─────────────
export function aPdf(d: DatosExportacion): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      layout: 'landscape',
      margin: 36,
      bufferPages: true,
      info: { Title: `SIGA - ${d.reporte.titulo}`, Author: 'SIGA', Creator: 'SIGA' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const izq = doc.page.margins.left;
    const ancho = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const limiteInferior = doc.page.height - doc.page.margins.bottom - 18;
    const cols = d.reporte.columnas;
    const totalPeso = cols.reduce((s, c) => s + (c.ancho ?? 1), 0);
    const anchos = cols.map((c) => (ancho * (c.ancho ?? 1)) / totalPeso);
    const derecha = (c: ColumnaReporte) => c.tipo === 'numero' || c.tipo === 'dinero';
    const PAD = 4;

    // Encabezado del documento
    doc.fillColor(`#${VERDE}`).font('Helvetica-Bold').fontSize(16).text(`SIGA · ${d.reporte.titulo}`, izq, doc.y);
    doc.moveDown(0.2).fillColor('#5F6B62').font('Helvetica').fontSize(9).text(d.reporte.descripcion);
    for (const linea of encabezado(d)) doc.text(linea);
    doc.moveDown(0.6);

    const filaEncabezado = () => {
      const y = doc.y;
      doc.rect(izq, y, ancho, 18).fill(`#${VERDE}`);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
      let x = izq;
      cols.forEach((c, i) => {
        doc.text(c.titulo, x + PAD, y + 5, { width: anchos[i]! - PAD * 2, align: derecha(c) ? 'right' : 'left', lineBreak: false, ellipsis: true });
        x += anchos[i]!;
      });
      doc.y = y + 18;
    };

    filaEncabezado();
    doc.font('Helvetica').fontSize(8);
    if (!d.filas.length) {
      doc.moveDown(1).fillColor('#5F6B62').fontSize(10).text('No hay registros con los filtros seleccionados.', izq, doc.y, { width: ancho, align: 'center' });
    }
    d.filas.forEach((f, idx) => {
      const textos = cols.map((c) => textoCelda(c, f[c.clave], d.zonaHoraria));
      doc.font('Helvetica').fontSize(8);
      const alto = Math.max(14, ...textos.map((t, i) => doc.heightOfString(t, { width: anchos[i]! - PAD * 2 }) + 6));
      if (doc.y + alto > limiteInferior) {
        doc.addPage();
        filaEncabezado();
        doc.font('Helvetica').fontSize(8);
      }
      const y = doc.y;
      if (idx % 2 === 1) doc.rect(izq, y, ancho, alto).fill('#F1F7F2');
      doc.fillColor('#1B221D');
      let x = izq;
      textos.forEach((t, i) => {
        doc.text(t, x + PAD, y + 3, { width: anchos[i]! - PAD * 2, align: derecha(cols[i]!) ? 'right' : 'left' });
        x += anchos[i]!;
      });
      doc.y = y + alto;
    });

    // Totales
    doc.moveDown(0.8);
    if (doc.y + 14 * d.totales.length > limiteInferior) doc.addPage();
    doc.moveTo(izq, doc.y).lineTo(izq + ancho, doc.y).strokeColor(`#${VERDE}`).lineWidth(1).stroke();
    doc.moveDown(0.4).fillColor('#1B221D').font('Helvetica-Bold').fontSize(9);
    for (const t of d.totales) doc.text(t, izq, doc.y, { width: ancho });

    // Pie de página con numeración
    const rango = doc.bufferedPageRange();
    for (let i = rango.start; i < rango.start + rango.count; i++) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(7).fillColor('#5F6B62').text(
        `SIGA · ${d.reporte.titulo} · Página ${i + 1} de ${rango.count}`,
        izq,
        limiteInferior + 6, // dentro del margen: evita que pdfkit cree una página nueva
        { width: ancho, align: 'center', lineBreak: false },
      );
    }
    doc.end();
  });
}

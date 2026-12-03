import PDFDocument from 'pdfkit';
import '../../utils/pdf-fonts';
import type { FinancialReport } from './reports.service';

/**
 * PDF officiel du rapport financier. Généré en mémoire (aucun stockage),
 * en A4 paysage pour accueillir les tableaux larges.
 */

const MARGIN = 36;
const ROW_HEIGHT = 17;

export interface PdfExportContext {
  report: FinancialReport;
  exportedBy: string;
  generatedAt: { date: string; time: string };
}

interface PdfColumn {
  label: string;
  width: number;
  align?: 'left' | 'right';
}

function formatMoney(value: number): string {
  const fixed = Math.abs(value).toFixed(2);
  const [integer, decimals] = fixed.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${value < 0 ? '-' : ''}${grouped},${decimals} DZD`;
}

function formatDate(value: string): string {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

function footerTop(doc: PDFKit.PDFDocument): number {
  return doc.page.height - MARGIN - 12;
}

function sectionTitle(doc: PDFKit.PDFDocument, title: string, y: number): number {
  let cursor = y;
  if (cursor > footerTop(doc) - 60) {
    doc.addPage();
    cursor = MARGIN;
  }
  doc.font('Helvetica-Bold').fontSize(12).fillColor('#111827').text(title, MARGIN, cursor);
  return cursor + 24;
}

function drawTable(
  doc: PDFKit.PDFDocument,
  columns: PdfColumn[],
  rows: string[][],
  startY: number,
  totalRow?: string[],
): number {
  let y = startY;
  const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);

  const drawHeader = (): void => {
    doc.rect(MARGIN, y, totalWidth, ROW_HEIGHT).fill('#E5E7EB');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111827');
    let x = MARGIN;
    columns.forEach((column) => {
      doc.text(column.label, x + 4, y + 4, {
        width: column.width - 8,
        align: column.align ?? 'left',
        lineBreak: false,
        ellipsis: true,
      });
      x += column.width;
    });
    y += ROW_HEIGHT;
  };

  drawHeader();
  rows.forEach((row, index) => {
    if (y + ROW_HEIGHT > footerTop(doc)) {
      doc.addPage();
      drawHeader();
    }
    if (index % 2 === 1) doc.rect(MARGIN, y, totalWidth, ROW_HEIGHT).fill('#F9FAFB');
    doc.font('Helvetica').fontSize(8).fillColor('#111827');
    let x = MARGIN;
    columns.forEach((column, cellIndex) => {
      doc.text(row[cellIndex] ?? '', x + 4, y + 4, {
        width: column.width - 8,
        align: column.align ?? 'left',
        lineBreak: false,
        ellipsis: true,
      });
      x += column.width;
    });
    y += ROW_HEIGHT;
  });

  if (totalRow) {
    if (y + ROW_HEIGHT > footerTop(doc)) {
      doc.addPage();
      drawHeader();
    }
    doc.moveTo(MARGIN, y).lineTo(MARGIN + totalWidth, y).lineWidth(0.8).stroke('#374151');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111827');
    let x = MARGIN;
    columns.forEach((column, cellIndex) => {
      doc.text(totalRow[cellIndex] ?? '', x + 4, y + 4, {
        width: column.width - 8,
        align: column.align ?? 'left',
        lineBreak: false,
        ellipsis: true,
      });
      x += column.width;
    });
    y += ROW_HEIGHT;
  }
  return y;
}

function drawCover(doc: PDFKit.PDFDocument, ctx: PdfExportContext): void {
  const width = doc.page.width - 2 * MARGIN;
  const { report, generatedAt, exportedBy } = ctx;

  doc.rect(MARGIN, MARGIN, width, 28).fill('#1F2937');
  doc.font('Helvetica-Bold').fontSize(14).fillColor('#FFFFFF')
    .text('KYOKUSHIN EVENT MANAGER', MARGIN, MARGIN + 8, { width, align: 'center' });

  doc.font('Helvetica-Bold').fontSize(20).fillColor('#111827')
    .text('RAPPORT FINANCIER', MARGIN, MARGIN + 48, { width, align: 'center' });
  doc.font('Helvetica').fontSize(9).fillColor('#4B5563')
    .text('Compétition Africaine de Kyokushin Kai', MARGIN, MARGIN + 76, { width, align: 'center' });
  doc.fontSize(9)
    .text(
      `Généré le ${formatDate(generatedAt.date)} à ${generatedAt.time} (Africa/Algiers)  •  Par : ${exportedBy}`,
      MARGIN,
      MARGIN + 94,
      { width, align: 'center' },
    );

  const filters = report.filters;
  const filterLines = [
    `• Types : ${filters.payment_type_codes
      .map((code) => filters.payment_type_labels?.[code] ?? code)
      .join(', ')}`,
    `• Pays : ${filters.country_ids.map((id) => filters.country_names?.[id] ?? String(id)).join(', ')}`,
    `• Rôle : ${filters.member_role ?? 'Tous'}`,
    `• Période : ${filters.from_date ? formatDate(filters.from_date) : '…'} → ${
      filters.to_date ? formatDate(filters.to_date) : '…'
    }`,
  ];

  let y = MARGIN + 126;
  doc.rect(MARGIN, y, width, 22).fill('#E5E7EB');
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827').text('FILTRES APPLIQUÉS', MARGIN + 8, y + 6);
  y += 30;
  doc.font('Helvetica').fontSize(9).fillColor('#111827');
  for (const line of filterLines) {
    doc.text(line, MARGIN + 8, y, { width: width - 16 });
    y += 14;
  }

  y += 10;
  doc.rect(MARGIN, y, width, 22).fill('#E5E7EB');
  doc.font('Helvetica-Bold').fontSize(10).text('SYNTHÈSE', MARGIN + 8, y + 6);
  y += 30;

  const { summary } = report;
  const leftLines = [
    `Participants concernés : ${summary.participants_count}`,
    `Paiements complets : ${summary.payments_done}`,
    `Paiements partiels : ${summary.payments_partial}`,
    `Aucun paiement : ${summary.payments_none}`,
  ];
  const rightLines = [
    `Total attendu : ${formatMoney(summary.total_expected)}`,
    `Total reçu : ${formatMoney(summary.total_received)}`,
    `Reste (net) : ${formatMoney(summary.total_remaining)}`,
  ];

  doc.font('Helvetica').fontSize(9).fillColor('#111827');
  leftLines.forEach((line, index) => {
    doc.text(line, MARGIN + 8, y + index * 16, { width: width / 2 - 16 });
  });
  rightLines.forEach((line, index) => {
    doc.text(line, MARGIN + width / 2, y + index * 16, { width: width / 2, align: 'right' });
  });
}

function drawCountrySection(doc: PDFKit.PDFDocument, report: FinancialReport, y: number): number {
  let cursor = sectionTitle(doc, 'Répartition par pays', y);
  const columns: PdfColumn[] = [
    { label: 'Pays', width: 180 },
    { label: 'Participants', width: 95, align: 'right' },
    { label: 'Attendu', width: 150, align: 'right' },
    { label: 'Reçu', width: 150, align: 'right' },
    { label: 'Reste', width: 150, align: 'right' },
  ];
  const rows = report.by_country.map((country) => [
    country.country_name,
    String(country.participants_count),
    formatMoney(country.total_expected),
    formatMoney(country.total_received),
    formatMoney(country.total_remaining),
  ]);
  const { summary } = report;
  return drawTable(
    doc,
    columns,
    rows,
    cursor,
    [
      'TOTAL GÉNÉRAL',
      String(summary.participants_count),
      formatMoney(summary.total_expected),
      formatMoney(summary.total_received),
      formatMoney(summary.total_remaining),
    ],
  );
}

function drawTypeSection(doc: PDFKit.PDFDocument, report: FinancialReport, y: number): number {
  const cursor = sectionTitle(doc, 'Répartition par type', y + 18);
  const columns: PdfColumn[] = [
    { label: 'Type', width: 125 },
    { label: 'Membres', width: 75, align: 'right' },
    { label: 'Payés', width: 65, align: 'right' },
    { label: 'Partiels', width: 70, align: 'right' },
    { label: 'Non payés', width: 80, align: 'right' },
    { label: 'Attendu', width: 108, align: 'right' },
    { label: 'Reçu', width: 108, align: 'right' },
    { label: 'Reste', width: 108, align: 'right' },
  ];
  const rows = report.by_type.map((row) => [
    row.payment_type_label,
    String(row.members_count),
    String(row.members_paid),
    String(row.members_partial),
    String(row.members_none),
    formatMoney(row.expected),
    formatMoney(row.received),
    formatMoney(row.remaining),
  ]);
  const { summary } = report;
  return drawTable(doc, columns, rows, cursor, [
    'TOTAL',
    String(summary.participants_count),
    String(summary.payments_done),
    String(summary.payments_partial),
    String(summary.payments_none),
    formatMoney(summary.total_expected),
    formatMoney(summary.total_received),
    formatMoney(summary.total_remaining),
  ]);
}

function drawDetailSection(doc: PDFKit.PDFDocument, report: FinancialReport, y: number): number {
  if (!report.details) return y;
  const cursor = sectionTitle(doc, 'Détail par membre', y + 18);
  const columns: PdfColumn[] = [
    { label: 'ID', width: 80 },
    { label: 'Nom', width: 120 },
    { label: 'Pays', width: 90 },
    { label: 'Rôle', width: 60 },
    { label: 'Type', width: 90 },
    { label: 'Statut', width: 55 },
    { label: 'Attendu', width: 85, align: 'right' },
    { label: 'Payé', width: 85, align: 'right' },
    { label: 'Reste', width: 85, align: 'right' },
  ];
  const rows = report.details.map((detail) => [
    detail.member_code,
    detail.member_name,
    detail.country_name,
    detail.member_role,
    detail.payment_type_label,
    detail.status === 'paid' ? 'Payé' : detail.status === 'partial' ? 'Partiel' : 'Non payé',
    formatMoney(detail.expected),
    formatMoney(detail.received),
    formatMoney(detail.remaining),
  ]);
  return drawTable(doc, columns, rows, cursor);
}

function drawFooters(doc: PDFKit.PDFDocument): void {
  const range = doc.bufferedPageRange();
  for (let page = range.start; page < range.start + range.count; page += 1) {
    doc.switchToPage(page);
    doc.font('Helvetica').fontSize(8).fillColor('#6B7280');
    const footerY = doc.page.height - MARGIN;
    doc.text('Kyokushin Event Manager — Rapport financier', MARGIN, footerY, {
      width: (doc.page.width - 2 * MARGIN) / 2,
      height: 10,
      lineBreak: false,
    });
    doc.text(`Page ${page - range.start + 1} / ${range.count}`, doc.page.width / 2, footerY, {
      width: (doc.page.width - 2 * MARGIN) / 2,
      height: 10,
      align: 'right',
      lineBreak: false,
    });
  }
}

function bufferFromDocument(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

export function generateFinancialPdfBuffer(ctx: PdfExportContext): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: MARGIN,
    bufferPages: true,
    info: {
      Title: 'Rapport financier — Kyokushin Event Manager',
      Author: ctx.exportedBy,
      Creator: 'Kyokushin Event Manager',
    },
  });

  drawCover(doc, ctx);
  doc.addPage();
  let y = drawCountrySection(doc, ctx.report, MARGIN);
  y = drawTypeSection(doc, ctx.report, y);
  drawDetailSection(doc, ctx.report, y);
  drawFooters(doc);

  return bufferFromDocument(doc);
}

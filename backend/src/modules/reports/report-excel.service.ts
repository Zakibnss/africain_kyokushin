import * as ExcelJS from 'exceljs';
import type { CountryBreakdown, FinancialReport, TypeBreakdown } from './reports.service';

/** Génération Excel du rapport : aucun fichier n'est écrit sur le serveur. */

const MONEY_FORMAT = '#,##0.00 DZD';
const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE5E7EB' },
};

export interface ExcelExportContext {
  report: FinancialReport;
  exportedBy: string;
  generatedAt: { date: string; time: string };
}

function styleHeader(row: ExcelJS.Row): void {
  row.font = { bold: true };
  row.fill = HEADER_FILL;
  row.alignment = { vertical: 'middle', horizontal: 'left' };
}

function styleTotal(row: ExcelJS.Row): void {
  row.font = { bold: true };
  row.getCell(1).border = { top: { style: 'thin' } };
}

function setMoney(cell: ExcelJS.Cell, value: number): void {
  cell.value = value;
  cell.numFmt = MONEY_FORMAT;
  cell.alignment = { vertical: 'middle', horizontal: 'right' };
}

function setWidths(sheet: ExcelJS.Worksheet, widths: number[]): void {
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
}

function configureTable(sheet: ExcelJS.Worksheet): void {
  sheet.views = [{ state: 'frozen', ySplit: 1, topLeftCell: 'A2', activeCell: 'A2' }];
}

/** L'auto-filter doit couvrir les lignes de données, pas seulement l'en-tête. */
function finalizeTable(sheet: ExcelJS.Worksheet, columnCount: number): void {
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, sheet.actualRowCount), column: columnCount },
  };
}

function typeLabel(codes: string[], report: FinancialReport): string {
  return codes
    .map(
      (code) =>
        report.filters.payment_type_labels?.[code] ??
        report.by_type.find((row) => row.payment_type_code === code)?.payment_type_label ??
        code,
    )
    .join(', ');
}

function countryLabel(ids: number[], report: FinancialReport): string {
  return ids
    .map(
      (id) =>
        report.filters.country_names?.[id] ??
        report.by_country.find((row) => row.country_id === id)?.country_name ??
        String(id),
    )
    .join(', ');
}

function summarySheet(workbook: ExcelJS.Workbook, ctx: ExcelExportContext): void {
  const sheet = workbook.addWorksheet('Résumé');
  setWidths(sheet, [34, 62]);
  const { report, exportedBy, generatedAt } = ctx;

  sheet.addRow(['KYOKUSHIN EVENT MANAGER']).font = { bold: true, size: 14 };
  sheet.addRow(['Rapport financier — Synthèse']).font = { bold: true, size: 12 };
  sheet.addRow([]);
  sheet.addRow([`Généré le ${generatedAt.date} à ${generatedAt.time} (Africa/Algiers)`]);
  sheet.addRow([`Exporté par : ${exportedBy}`]);
  sheet.addRow([]);

  const filtersTitle = sheet.addRow(['FILTRES APPLIQUÉS']);
  styleHeader(filtersTitle);
  sheet.addRow(['Types', typeLabel(report.filters.payment_type_codes, report)]);
  sheet.addRow(['Pays', countryLabel(report.filters.country_ids, report)]);
  sheet.addRow(['Rôle', report.filters.member_role ?? 'Tous']);
  sheet.addRow([
    'Période',
    report.filters.from_date || report.filters.to_date
      ? `${report.filters.from_date ?? '…'} → ${report.filters.to_date ?? '…'}`
      : 'Toutes les dates',
  ]);
  sheet.addRow(['Zeros inclus', report.filters.include_zero ? 'Oui' : 'Non']);
  sheet.addRow([]);

  const summaryTitle = sheet.addRow(['SYNTHÈSE']);
  styleHeader(summaryTitle);
  const { summary } = report;
  sheet.addRow(['Participants concernés', summary.participants_count]);
  sheet.addRow(['Paiements complets', summary.payments_done]);
  sheet.addRow(['Paiements partiels', summary.payments_partial]);
  sheet.addRow(['Aucun paiement', summary.payments_none]);
  const expected = sheet.addRow(['Total attendu']);
  setMoney(expected.getCell(2), summary.total_expected);
  const received = sheet.addRow(['Total reçu']);
  setMoney(received.getCell(2), summary.total_received);
  const remaining = sheet.addRow(['Reste à recevoir (net)']);
  setMoney(remaining.getCell(2), summary.total_remaining);
}

const COUNTRY_HEADERS = [
  'Pays',
  'Type',
  'Membres concernés',
  'Payés',
  'Partiels',
  'Non payés',
  'Attendu',
  'Reçu',
  'Reste',
];

function countryTypeRow(sheet: ExcelJS.Worksheet, countryName: string, row: TypeBreakdown): void {
  const sheetRow = sheet.addRow([
    countryName,
    row.payment_type_label,
    row.members_count,
    row.members_paid,
    row.members_partial,
    row.members_none,
  ]);
  setMoney(sheetRow.getCell(7), row.expected);
  setMoney(sheetRow.getCell(8), row.received);
  setMoney(sheetRow.getCell(9), row.remaining);
}

function countrySubtotal(sheet: ExcelJS.Worksheet, country: CountryBreakdown): void {
  const sheetRow = sheet.addRow([
    `Sous-total ${country.country_name}`,
    '',
    country.participants_count,
    country.by_type.reduce((sum, row) => sum + row.members_paid, 0),
    country.by_type.reduce((sum, row) => sum + row.members_partial, 0),
    country.by_type.reduce((sum, row) => sum + row.members_none, 0),
  ]);
  setMoney(sheetRow.getCell(7), country.total_expected);
  setMoney(sheetRow.getCell(8), country.total_received);
  setMoney(sheetRow.getCell(9), country.total_remaining);
  styleTotal(sheetRow);
}

function byCountrySheet(workbook: ExcelJS.Workbook, report: FinancialReport): void {
  const sheet = workbook.addWorksheet('Par pays');
  setWidths(sheet, [24, 20, 18, 10, 11, 12, 18, 18, 18]);
  const header = sheet.addRow(COUNTRY_HEADERS);
  styleHeader(header);
  configureTable(sheet);

  for (const country of report.by_country) {
    for (const row of country.by_type) countryTypeRow(sheet, country.country_name, row);
    countrySubtotal(sheet, country);
  }

  const { summary } = report;
  const total = sheet.addRow([
    'TOTAL GÉNÉRAL',
    '',
    summary.participants_count,
    summary.payments_done,
    summary.payments_partial,
    summary.payments_none,
  ]);
  setMoney(total.getCell(7), summary.total_expected);
  setMoney(total.getCell(8), summary.total_received);
  setMoney(total.getCell(9), summary.total_remaining);
  styleTotal(total);
  finalizeTable(sheet, COUNTRY_HEADERS.length);
}

const TYPE_HEADERS = [
  'Type',
  'Membres concernés',
  'Payés',
  'Partiels',
  'Non payés',
  'Attendu',
  'Reçu',
  'Reste',
];

function byTypeSheet(workbook: ExcelJS.Workbook, report: FinancialReport): void {
  const sheet = workbook.addWorksheet('Par type');
  setWidths(sheet, [22, 18, 10, 11, 12, 18, 18, 18]);
  const header = sheet.addRow(TYPE_HEADERS);
  styleHeader(header);
  configureTable(sheet);

  for (const row of report.by_type) {
    const sheetRow = sheet.addRow([
      row.payment_type_label,
      row.members_count,
      row.members_paid,
      row.members_partial,
      row.members_none,
    ]);
    setMoney(sheetRow.getCell(6), row.expected);
    setMoney(sheetRow.getCell(7), row.received);
    setMoney(sheetRow.getCell(8), row.remaining);
  }

  const { summary } = report;
  const total = sheet.addRow([
    'TOTAL GÉNÉRAL',
    summary.participants_count,
    summary.payments_done,
    summary.payments_partial,
    summary.payments_none,
  ]);
  setMoney(total.getCell(6), summary.total_expected);
  setMoney(total.getCell(7), summary.total_received);
  setMoney(total.getCell(8), summary.total_remaining);
  styleTotal(total);
  finalizeTable(sheet, TYPE_HEADERS.length);
}

const DETAIL_HEADERS = [
  'ID',
  'Nom',
  'Pays',
  'Rôle',
  'Type',
  'Statut',
  'Attendu',
  'Payé',
  'Reste',
];

function detailSheet(workbook: ExcelJS.Workbook, report: FinancialReport): void {
  if (!report.details) return;
  const sheet = workbook.addWorksheet('Détail par membre');
  setWidths(sheet, [18, 28, 22, 14, 20, 12, 18, 18, 18]);
  const header = sheet.addRow(DETAIL_HEADERS);
  styleHeader(header);
  configureTable(sheet);

  for (const detail of report.details) {
    const sheetRow = sheet.addRow([
      detail.member_code,
      detail.member_name,
      detail.country_name,
      detail.member_role,
      detail.payment_type_label,
      detail.status === 'paid' ? 'Payé' : detail.status === 'partial' ? 'Partiel' : 'Non payé',
    ]);
    setMoney(sheetRow.getCell(7), detail.expected);
    setMoney(sheetRow.getCell(8), detail.received);
    setMoney(sheetRow.getCell(9), detail.remaining);
  }
  finalizeTable(sheet, DETAIL_HEADERS.length);
}

export async function generateFinancialExcelBuffer(ctx: ExcelExportContext): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Kyokushin Event Manager';
  workbook.created = new Date();
  workbook.subject = 'Rapport financier agrégé';

  summarySheet(workbook, ctx);
  byCountrySheet(workbook, ctx.report);
  byTypeSheet(workbook, ctx.report);
  detailSheet(workbook, ctx.report);

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

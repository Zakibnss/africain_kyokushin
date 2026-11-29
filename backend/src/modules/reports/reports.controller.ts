import { currentUser } from '../../middleware/auth';
import { logAudit } from '../../services/audit.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { algiersDate, algiersTime } from '../../utils/time';
import { generateFinancialExcelBuffer } from './report-excel.service';
import { generateFinancialPdfBuffer } from './report-pdf.service';
import { buildFinancialReport } from './reports.service';
import {
  financialReportQuerySchema,
  reportExportQuerySchema,
} from './reports.schemas';

/** Nom de fichier unique et horodaté dans le fuseau officiel de l'événement. */
function reportFilename(extension: 'xlsx' | 'pdf'): string {
  const stamp = `${algiersDate().replaceAll('-', '')}-${algiersTime().replace(':', '')}`;
  return `rapport-financier-${stamp}.${extension}`;
}

export const getFinancialReport = asyncHandler(async (req, res) => {
  const query = financialReportQuerySchema.parse(req.query);
  const report = await buildFinancialReport(query);
  const user = currentUser(req);

  await logAudit({
    actorId: user.id,
    action: 'report_financial_generated',
    entityTable: 'reports',
    entityId: null,
    details: {
      filters: report.filters,
      participants_count: report.summary.participants_count,
      total_received: report.summary.total_received,
    },
  });

  res.json(report);
});

export const exportFinancialReport = asyncHandler(async (req, res) => {
  const { format, ...query } = reportExportQuerySchema.parse(req.query);
  const report = await buildFinancialReport(query);
  const user = currentUser(req);
  const exportedBy = user.display_name ?? user.email ?? 'Utilisateur';
  const generatedAt = { date: algiersDate(), time: algiersTime() };
  const filename = reportFilename(format);

  const buffer =
    format === 'xlsx'
      ? await generateFinancialExcelBuffer({ report, exportedBy, generatedAt })
      : await generateFinancialPdfBuffer({ report, exportedBy, generatedAt });

  await logAudit({
    actorId: user.id,
    action: 'report_financial_exported',
    entityTable: 'reports',
    entityId: null,
    details: { format, filters: report.filters, filename },
  });

  res.setHeader(
    'Content-Type',
    format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.send(buffer);
});

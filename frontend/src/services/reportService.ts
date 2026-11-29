import type { FinancialReport, ReportFormat, ReportQuery } from '../types/report';
import { api } from './authService';

function paramsOf(query: ReportQuery, format?: ReportFormat): Record<string, string> {
  const params: Record<string, string> = {};
  if (query.payment_type_codes?.length) {
    params.payment_type_codes = query.payment_type_codes.join(',');
  }
  if (query.country_ids?.length) {
    params.country_ids = query.country_ids.join(',');
  }
  if (query.member_role) params.member_role = query.member_role;
  if (query.from_date) params.from_date = query.from_date;
  if (query.to_date) params.to_date = query.to_date;
  params.include_zero = String(query.include_zero ?? false);
  params.include_details = String(query.include_details ?? false);
  if (format) params.format = format;
  return params;
}

function filenameFromDisposition(disposition: string | undefined, fallback: string): string {
  const plain = /filename="?([^";]+)"?/i.exec(disposition ?? '');
  return plain?.[1]?.trim() || fallback;
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export const reportService = {
  get(query: ReportQuery): Promise<FinancialReport> {
    return api.get<FinancialReport>('/reports/financial', { params: paramsOf(query) }).then((res) => res.data);
  },

  /** Télécharge l'export généré côté backend avec EXACTEMENT les mêmes filtres. */
  async download(query: ReportQuery, format: ReportFormat): Promise<void> {
    const response = await api.get<Blob>('/reports/financial/export', {
      params: paramsOf(query, format),
      responseType: 'blob',
    });
    const contentType = String(response.headers['content-type'] ?? '');
    if (contentType.includes('application/json')) {
      const body = JSON.parse(await response.data.text()) as { message?: string; error?: string };
      throw new Error(body.message ?? body.error ?? 'Export impossible.');
    }
    const filename = filenameFromDisposition(
      response.headers['content-disposition'] as string | undefined,
      `rapport-financier.${format}`,
    );
    saveBlob(response.data, filename);
  },
};

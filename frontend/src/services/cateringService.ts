import axios from 'axios';
import { api } from './authService';
import type {
  AlreadyServedResponse,
  CateringHistoryResponse,
  CateringReportResponse,
  HistoryParams,
  MealStatusResponse,
  ReportParams,
  ValidateMealRequest,
  ValidateMealResponse,
} from '../types/catering';

/** Timeout strict de 5 s pour l'écran de scan (évite de bloquer la douchette). */
const SCAN_TIMEOUT_MS = 5_000;

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function errorBody(error: unknown): { error?: string; status?: string } | undefined {
  if (!axios.isAxiosError(error)) return undefined;
  return error.response?.data as { error?: string; status?: string } | undefined;
}

export type ScanErrorKind = 'duplicate' | 'not_found' | 'network' | 'server' | 'other';

/** Traduction des réponses du POST /validate pour le feedback couleur. */
export function scanErrorKind(error: unknown): ScanErrorKind {
  if (!axios.isAxiosError(error)) return 'other';
  const status = error.response?.status;
  if (status === 409 && errorBody(error)?.error === 'already_served') return 'duplicate';
  if (status === 404) return 'not_found';
  if (!error.response) return 'network';
  if (status !== undefined && status >= 500) return 'server';
  return 'other';
}

export function duplicatePayload(error: unknown): AlreadyServedResponse | null {
  if (scanErrorKind(error) !== 'duplicate' || !axios.isAxiosError(error)) return null;
  const data = error.response?.data as (AlreadyServedResponse & { error?: string }) | undefined;
  if (!data?.member) return null;
  return {
    status: 'already_served',
    validated_at: data.validated_at,
    validated_by_name: data.validated_by_name ?? 'Utilisateur inconnu',
    member: data.member,
  };
}

export const cateringService = {
  validate(body: ValidateMealRequest): Promise<ValidateMealResponse> {
    return api
      .post<ValidateMealResponse>('/catering/validate', body, { timeout: SCAN_TIMEOUT_MS })
      .then((res) => res.data);
  },

  status(params: {
    member_id?: string;
    member_code?: string;
    meal_date: string;
    meal: string;
  }): Promise<MealStatusResponse> {
    return api.get<MealStatusResponse>('/catering/status', { params }).then((res) => res.data);
  },

  reports(params: ReportParams): Promise<CateringReportResponse> {
    return api.get<CateringReportResponse>('/catering/reports', { params }).then((res) => res.data);
  },

  history(params: HistoryParams): Promise<CateringHistoryResponse> {
    return api.get<CateringHistoryResponse>('/catering/history', { params }).then((res) => res.data);
  },

  async downloadExport(date: string, meal: string): Promise<void> {
    const response = await api.get<Blob>('/catering/export', {
      params: { date, meal },
      responseType: 'blob',
      timeout: 15_000,
    });
    const disposition = response.headers['content-disposition'] as string | undefined;
    const match = /filename="?([^";]+)"?/i.exec(disposition ?? '');
    downloadBlob(new Blob([response.data as BlobPart]), match?.[1] ?? `repas-${meal}-${date}.xlsx`);
  },
};

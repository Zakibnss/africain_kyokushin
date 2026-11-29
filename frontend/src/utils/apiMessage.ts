import axios from 'axios';

interface ApiErrorBody {
  message?: string;
  error?: string;
  details?: Array<{ message?: string }>;
}

function body(error: unknown): ApiErrorBody | undefined {
  if (!axios.isAxiosError(error)) return undefined;
  return error.response?.data as ApiErrorBody | undefined;
}

export function apiMessage(error: unknown, fallback = 'Une erreur est survenue.'): string {
  const data = body(error);
  return data?.message ?? data?.error ?? data?.details?.[0]?.message ?? fallback;
}

export function apiErrorCode(error: unknown): string | undefined {
  return body(error)?.error;
}

/** Données métier exposées à la racine d'une erreur API (current, members, excluded…). */
export function apiErrorData<T = Record<string, unknown>>(error: unknown): T | undefined {
  return body(error) as unknown as T | undefined;
}

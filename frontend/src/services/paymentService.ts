import { api } from './authService';
import type {
  CollectivePaymentRequest,
  CollectivePaymentResponse,
  CreateRateRequest,
  IndividualPaymentRequest,
  IndividualPaymentResponse,
  MemberPaymentHistoryResponse,
  PaymentRateDTO,
  PaymentStatusParams,
  PaymentStatusResponse,
  PaymentTypeDTO,
  TransactionDetailResponse,
  UpdateRateRequest,
} from '../types/payment';

function paramsOf(values: object): Record<string, string | number | boolean | undefined> {
  const result: Record<string, string | number | boolean | undefined> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    result[key] = Array.isArray(value)
      ? value.join(',')
      : (value as string | number | boolean);
  }
  return result;
}

export const paymentService = {
  types(): Promise<{ data: PaymentTypeDTO[] }> {
    return api.get<{ data: PaymentTypeDTO[] }>('/payments/types').then((res) => res.data);
  },

  rates(params: {
    payment_type_code?: string;
    country_id?: number;
    member_role?: string;
    active?: boolean;
  } = {}): Promise<{ data: PaymentRateDTO[] }> {
    return api
      .get<{ data: PaymentRateDTO[] }>('/payments/rates', { params: paramsOf(params) })
      .then((res) => res.data);
  },

  createRate(body: CreateRateRequest): Promise<{ rate: PaymentRateDTO }> {
    return api.post<{ rate: PaymentRateDTO }>('/payments/rates', body).then((res) => res.data);
  },

  updateRate(id: number, body: UpdateRateRequest): Promise<{ rate: PaymentRateDTO }> {
    return api.put<{ rate: PaymentRateDTO }>(`/payments/rates/${id}`, body).then((res) => res.data);
  },

  async deactivateRate(id: number): Promise<void> {
    await api.delete(`/payments/rates/${id}`);
  },

  individual(body: IndividualPaymentRequest): Promise<IndividualPaymentResponse> {
    return api.post<IndividualPaymentResponse>('/payments/individual', body).then((res) => res.data);
  },

  collective(body: CollectivePaymentRequest): Promise<CollectivePaymentResponse> {
    return api.post<CollectivePaymentResponse>('/payments/collective', body).then((res) => res.data);
  },

  history(
    memberId: string,
    params: { by?: 'member_id' | 'uuid'; page?: number; page_size?: number } = {},
  ): Promise<MemberPaymentHistoryResponse> {
    return api
      .get<MemberPaymentHistoryResponse>(`/payments/member/${encodeURIComponent(memberId)}`, {
        params: paramsOf(params),
      })
      .then((res) => res.data);
  },

  transaction(id: string): Promise<TransactionDetailResponse> {
    return api
      .get<TransactionDetailResponse>(`/payments/transactions/${encodeURIComponent(id)}`)
      .then((res) => res.data);
  },

  cancel(id: string, reason: string): Promise<{ transaction: TransactionDetailResponse['transaction'] }> {
    return api
      .post<{ transaction: TransactionDetailResponse['transaction'] }>(
        `/payments/transactions/${encodeURIComponent(id)}/cancel`,
        { reason },
      )
      .then((res) => res.data);
  },

  /** Phase 7 : liste paginée des statuts (une seule requête, calcul backend). */
  getStatusList(params: PaymentStatusParams = {}): Promise<PaymentStatusResponse> {
    return api
      .get<PaymentStatusResponse>('/payments/status', { params: paramsOf(params) })
      .then((res) => res.data);
  },

  /** Alias conservé pour le KPI de la page Paiements. */
  status(params: PaymentStatusParams = {}): Promise<PaymentStatusResponse> {
    return paymentService.getStatusList(params);
  },
};

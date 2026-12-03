import type { CountryDTO } from './member';
import type { MemberRole, PaymentCode, PaymentStatusValue } from './participant';

export type PaymentMode = 'individual' | 'collective';
export type TransactionStatus = 'validated' | 'cancelled';
export type GlobalPaymentStatus = 'none' | 'partial' | 'paid' | 'not_applicable_all';
export type PaymentCurrency = 'DZD' | 'EUR';

export const PAYMENT_CURRENCIES: PaymentCurrency[] = ['DZD', 'EUR'];

export const PAYMENT_CURRENCY_LABELS: Record<PaymentCurrency, string> = {
  DZD: 'Dinar (DZD)',
  EUR: 'Euro (EUR)',
};

export const PAYMENT_TYPE_LABELS: Record<PaymentCode, string> = {
  kata: 'Kata',
  kumite: 'Kumite',
  accommodation: 'Hébergement',
  technical_stage: 'Stage technique',
  referee_stage: 'Stage arbitres',
};

export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'check', 'mobile'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Espèces',
  bank_transfer: 'Virement',
  check: 'Chèque',
  mobile: 'Mobile',
};

export const STATUS_LABELS: Record<PaymentStatusValue, string> = {
  paid: 'Payé',
  partial: 'Partiel',
  none: 'Non payé',
  not_applicable: 'Non applicable',
};

export function formatAmount(amount: number, currency: PaymentCurrency = 'DZD'): string {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(amount)} ${currency}`;
}

export function statusBadgeClass(status: PaymentStatusValue | TransactionStatus | GlobalPaymentStatus): string {
  if (status === 'paid' || status === 'validated') {
    return 'bg-emerald-100 text-emerald-700';
  }
  if (status === 'partial') return 'bg-amber-100 text-amber-700';
  if (status === 'cancelled' || status === 'not_applicable_all') return 'bg-slate-200 text-slate-600';
  return 'bg-rose-100 text-rose-700';
}

export function statusLabel(status: PaymentStatusValue | TransactionStatus | GlobalPaymentStatus): string {
  if (status in STATUS_LABELS) return STATUS_LABELS[status as PaymentStatusValue];
  if (status === 'validated') return 'Validée';
  if (status === 'cancelled') return 'Annulée';
  if (status === 'not_applicable_all') return 'N/A';
  return status;
}

export interface PaymentTypeDTO {
  id: number;
  code: PaymentCode;
  label: string;
  description: string | null;
  active: boolean;
}

export interface PaymentRateDTO {
  id: number;
  payment_type: { code: PaymentCode; label: string };
  country: CountryDTO | null;
  member_role: MemberRole | null;
  amount: number;
  currency: PaymentCurrency;
  valid_from: string;
  valid_to: string | null;
  active: boolean;
}

export interface CreateRateRequest {
  payment_type_code: PaymentCode;
  country_id?: number | null;
  member_role?: MemberRole | null;
  amount: number;
  currency?: PaymentCurrency;
  valid_from?: string;
  valid_to?: string | null;
}

export type UpdateRateRequest = Partial<Omit<CreateRateRequest, 'payment_type_code'>> & {
  active?: boolean;
};

export interface MemberPaymentStatusDTO {
  payment_type: PaymentCode;
  amount_paid: number;
  amount_expected: number;
  status: PaymentStatusValue;
  currency: PaymentCurrency;
}

export interface TransactionDTO {
  id: string;
  transaction_ref: string;
  payment_type_code: PaymentCode;
  payment_type_label: string;
  mode: PaymentMode;
  status: TransactionStatus;
  total_amount: number;
  currency: PaymentCurrency;
  participant_count: number;
  country: { id: number | null; name: string | null; iso2: string | null };
  payment_method: string | null;
  external_reference: string | null;
  notes: string | null;
  created_at: string;
  created_by: string | null;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancelled_by_name: string | null;
  cancellation_reason: string | null;
  has_issued_receipts?: boolean;
}

export interface IndividualPaymentRequest {
  member_id?: string;
  member_code?: string;
  payment_type_code: PaymentCode;
  amount: number;
  payment_method?: PaymentMethod;
  external_reference?: string;
  notes?: string;
  override_already_paid?: boolean;
}

export interface IndividualPaymentResponse {
  transaction: TransactionDTO;
  allocation: { id: string; member_id: string; amount: number };
  new_status: PaymentStatusValue;
  member: {
    member_id: string;
    member_code: string;
    first_name: string;
    last_name: string;
  };
  warning?: string;
}

export interface CollectivePaymentRequest {
  payment_type_code: PaymentCode;
  country_id: number;
  member_ids: string[];
  price_per_person: number;
  payment_method?: PaymentMethod;
  external_reference?: string;
  notes?: string;
  exclude_already_paid?: boolean;
  override_confirmed?: boolean;
}

export interface CollectiveMemberStatusDTO {
  member_id: string;
  member_code: string;
  amount_allocated: number;
  previous_status: PaymentStatusValue;
  new_status: PaymentStatusValue;
}

export interface CollectivePaymentResponse {
  transaction: TransactionDTO;
  allocations: Array<{ id: string; member_id: string; member_code: string; amount: number }>;
  excluded: Array<{ member_id: string; member_code: string; reason: 'already_paid' }>;
  member: { country: { id: number; name: string; iso2: string } };
  /** Prix unitaire réellement appliqué par le serveur. */
  price_per_person: number;
  /** Statut avant/après pour chaque participant effectivement facturé. */
  per_member_status: CollectiveMemberStatusDTO[];
  warning?: string;
}

export interface HistoryTransaction {
  id: string;
  transaction_ref: string;
  type_code: PaymentCode;
  type_label: string;
  mode: PaymentMode;
  status: TransactionStatus;
  total_amount: number;
  my_allocation_amount: number;
  payment_method: string | null;
  external_reference: string | null;
  created_at: string;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
}

export interface MemberPaymentHistoryResponse {
  member: {
    member_id: string;
    member_code: string;
    first_name: string;
    last_name: string;
    country: { id: number | null; name: string | null; iso2: string | null };
    role: MemberRole;
  };
  summary: { total_paid: number; by_type: MemberPaymentStatusDTO[] };
  transactions: HistoryTransaction[];
  total: number;
  page: number;
  page_size: number;
}

export interface PaymentStatusRow {
  member_id: string;
  member_code: string;
  first_name: string;
  last_name: string;
  country: CountryDTO | null;
  role: MemberRole;
  by_type: MemberPaymentStatusDTO[];
  /** Sommes des types applicables, calculées par le backend. */
  total_paid: number;
  total_expected: number;
  global_status: GlobalPaymentStatus;
}

export interface PaymentStatusParams {
  country_id?: number;
  role?: MemberRole;
  search?: string;
  status_filter?: 'all' | 'none' | 'partial' | 'paid';
  payment_type_codes?: PaymentCode[];
  summary?: boolean;
  page?: number;
  page_size?: number;
}

export interface PaymentStatusResponse {
  data: PaymentStatusRow[];
  total: number;
  page: number;
  page_size: number;
  summary?: { date: string; count: number; total_amount: number };
}

export interface TransactionDetailResponse {
  transaction: TransactionDTO;
  allocations: Array<{
    id: string;
    member_id: string;
    member_code: string;
    first_name: string;
    last_name: string;
    amount: number;
  }>;
}

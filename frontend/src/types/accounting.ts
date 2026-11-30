import type { PaymentCode } from './participant';

export type AccountingPeriod = 'today' | 'week' | 'month' | 'all';

export interface AccountingPeriodInfo {
  from: string;
  to: string;
  label: string;
}

export interface AccountingKpis {
  total_received: number;
  total_cancelled: number;
  transactions_validated: number;
  transactions_cancelled: number;
  receipts_issued: number;
  receipts_cancelled: number;
  members_paid: number;
  members_partial: number;
  members_unpaid: number;
  currency: 'DZD';
}

export interface AccountingToday {
  date: string;
  total_received: number;
  transactions_count: number;
  receipts_count: number;
  last_transaction_at: string | null;
}

export interface AccountingPaymentTypeBreakdown {
  code: PaymentCode;
  label: string;
  received: number;
  expected: number;
  remaining: number;
  transactions_count: number;
}

export interface AccountingCountryBreakdown {
  country_id: number;
  country_name: string;
  iso2: string | null;
  received: number;
  members_count: number;
  paid_count: number;
}

export interface AccountingRecentTransaction {
  id: string;
  transaction_ref: string;
  created_at: string;
  created_by_name: string | null;
  payment_type_label: string;
  mode: 'individual' | 'collective';
  total_amount: number;
  currency: 'DZD';
  status: 'validated' | 'cancelled';
  participant_count: number;
  country_name: string | null;
}

export interface AccountingRecentCancellation {
  id: string;
  transaction_ref: string;
  cancelled_at: string;
  cancelled_by_name: string | null;
  payment_type_label: string;
  amount: number;
  reason: string | null;
}

export type AccountingAlertType =
  | 'many_cancellations_today'
  | 'receipt_cancelled_today'
  | 'large_transaction'
  | 'surplus_payment';

export type AccountingAlertSeverity = 'info' | 'warning' | 'critical';

export interface AccountingAlert {
  type: AccountingAlertType;
  severity: AccountingAlertSeverity;
  message: string;
  related_ids?: string[];
}

export interface AccountingDashboard {
  period: AccountingPeriodInfo;
  kpis: AccountingKpis;
  today: AccountingToday;
  by_payment_type: AccountingPaymentTypeBreakdown[];
  by_country: AccountingCountryBreakdown[];
  recent_transactions: AccountingRecentTransaction[];
  recent_cancellations: AccountingRecentCancellation[];
  alerts: AccountingAlert[];
}

export interface AccountingDashboardQuery {
  period?: AccountingPeriod;
  from_date?: string;
  to_date?: string;
}

export const ACCOUNTING_PERIOD_LABELS: Record<AccountingPeriod, string> = {
  today: "Aujourd'hui",
  week: 'Cette semaine',
  month: 'Ce mois',
  all: 'Tout',
};

/** Affichage strictement Africa/Algiers d'un horodatage ISO. */
export function formatAccountingTimestamp(value: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Algiers',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
}

export function accountingAlertHref(alert: AccountingAlert): string {
  if (alert.type === 'many_cancellations_today') return '/payments?status=cancelled';
  if (alert.type === 'receipt_cancelled_today') return '/receipts/list?status=cancelled';
  if (alert.type === 'surplus_payment') return '/payment-status?status=paid';
  const relatedId = alert.related_ids?.[0];
  return relatedId ? `/payments/transactions/${relatedId}` : '/payments';
}

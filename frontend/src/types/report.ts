import type { MemberRole, PaymentCode } from './participant';

export type ReportFormat = 'xlsx' | 'pdf';
export type ReportDetailStatus = 'paid' | 'partial' | 'none';

/** Filtres envoyés au backend (CSV sérialisés dans l'URL côté page). */
export interface ReportQuery {
  payment_type_codes?: PaymentCode[];
  country_ids?: number[];
  member_role?: MemberRole;
  from_date?: string;
  to_date?: string;
  include_zero?: boolean;
  include_details?: boolean;
}

export interface ReportFilters {
  payment_type_codes: string[];
  country_ids: number[];
  member_role?: MemberRole;
  from_date?: string;
  to_date?: string;
  include_zero: boolean;
  include_details: boolean;
  payment_type_labels?: Record<string, string>;
  country_names?: Record<number, string>;
}

export interface ReportTypeBreakdown {
  payment_type_code: string;
  payment_type_label: string;
  expected: number;
  received: number;
  remaining: number;
  members_count: number;
  members_paid: number;
  members_partial: number;
  members_none: number;
}

export interface ReportCountryBreakdown {
  country_id: number;
  country_name: string;
  country_iso2: string;
  by_type: ReportTypeBreakdown[];
  total_expected: number;
  total_received: number;
  total_remaining: number;
  participants_count: number;
}

export interface ReportSummary {
  participants_count: number;
  payments_done: number;
  payments_partial: number;
  payments_none: number;
  total_expected: number;
  total_received: number;
  total_remaining: number;
  currency: 'DZD';
}

export interface ReportDetail {
  member_id: string;
  member_code: string;
  member_name: string;
  country_id: number;
  country_name: string;
  country_iso2: string;
  member_role: MemberRole;
  payment_type_code: string;
  payment_type_label: string;
  status: ReportDetailStatus;
  expected: number;
  received: number;
  remaining: number;
}

export interface FinancialReport {
  filters: ReportFilters;
  summary: ReportSummary;
  by_country: ReportCountryBreakdown[];
  by_type: ReportTypeBreakdown[];
  details?: ReportDetail[];
}

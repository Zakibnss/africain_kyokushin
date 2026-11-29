import type { PaymentCode } from './participant';

export type ReceiptStatus = 'issued' | 'cancelled';
export type ReceiptScope = 'global' | 'per_member' | 'both';

export interface ReceiptMemberBase {
  member_id: string;
  first_name: string;
  last_name: string;
}

export interface ReceiptMember extends ReceiptMemberBase {
  uuid: string;
  country: { name: string | null; iso2: string | null } | null;
  role: string;
}

export interface ReceiptTypeLine {
  code: string;
  label: string;
  amount_paid: number;
  amount_remaining: number;
}

export interface ReceiptParticipant {
  code: string;
  name: string;
  amount: number;
}

export interface GeneratedReceipt {
  id: string;
  receipt_number: string;
  transaction_id: string;
  transaction_ref: string;
  member: ReceiptMemberBase;
  types: ReceiptTypeLine[];
  total_amount: number;
  issued_at: string;
  pdf_url: string | null;
  pdf_ready: boolean;
}

export interface ExcludedType {
  code: string;
  reason: 'no_payment' | 'not_applicable';
}

export interface GenerateReceiptResponse {
  receipts: GeneratedReceipt[];
  excluded: ExcludedType[];
  warnings?: string[];
}

export interface CollectiveGlobalReceipt {
  id: string;
  receipt_number: string;
  pdf_url: string | null;
  pdf_ready: boolean;
}

export interface CollectiveMemberReceipt {
  id: string;
  receipt_number: string;
  member: ReceiptMemberBase;
  amount: number;
  pdf_url: string | null;
  pdf_ready: boolean;
}

export interface GenerateCollectiveResponse {
  global?: CollectiveGlobalReceipt;
  per_member: CollectiveMemberReceipt[];
  warnings?: string[];
}

export interface ReceiptDTO {
  id: string;
  receipt_number: string;
  transaction_id: string;
  transaction_ref: string;
  member: ReceiptMember | null;
  status: ReceiptStatus;
  issued_at: string;
  issued_by: string | null;
  issued_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancelled_by_name: string | null;
  cancellation_reason: string | null;
  mode: 'individual' | 'collective';
  payment_method: string | null;
  external_reference: string | null;
  notes: string | null;
  type: { code: string; label: string };
  lines: Array<{ label: string; amount: number; remaining?: number }>;
  total_amount: number;
  total_remaining: number;
  participants: ReceiptParticipant[];
  pdf_url: string | null;
  pdf_ready: boolean;
}

export interface ReceiptListParams {
  member_id?: string;
  member_code?: string;
  transaction_id?: string;
  status?: ReceiptStatus;
  from_date?: string;
  to_date?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

export interface ReceiptListResponse {
  data: ReceiptDTO[];
  total: number;
  page: number;
  page_size: number;
}

export interface ReceiptPdfResponse {
  url: string;
  filename: string;
  expires_in: number;
}

export interface CancelReceiptResponse {
  receipt: ReceiptDTO;
}

export const RECEIPT_TYPE_CODES: PaymentCode[] = [
  'kata',
  'kumite',
  'accommodation',
  'technical_stage',
  'referee_stage',
];

export function receiptStatusLabel(status: ReceiptStatus): string {
  return status === 'issued' ? 'Émis' : 'Annulé';
}

export function receiptStatusClass(status: ReceiptStatus): string {
  return status === 'issued'
    ? 'bg-emerald-100 text-emerald-700'
    : 'bg-rose-100 text-rose-700';
}

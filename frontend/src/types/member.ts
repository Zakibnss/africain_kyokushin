import type { MemberRole } from './participant';

export const MEMBER_ROLE_LABELS: Record<MemberRole, string> = {
  athlete: 'Athlète',
  coach: 'Coach',
  referee: 'Arbitre',
  organizer: 'Organisateur',
  vip: 'VIP',
  doctor: 'Médecin',
  companion: 'Accompagnant',
};

export interface CountryDTO {
  id: number;
  name: string;
  iso2: string;
}

/**
 * La « catégorie » n'existe PAS dans le schéma members fourni : elle est
 * volontairement absente de cette phase (aucune colonne, aucun champ UI).
 */
export interface MemberDTO {
  id: string;
  member_id: string;
  first_name: string;
  last_name: string;
  country: CountryDTO | null;
  role: MemberRole;
  created_at: string;
  updated_at: string;
  has_active_qr: boolean;
  qr_revoked_at: string | null;
  /** Présent depuis la Phase 3 : badge « Hébergé / Non hébergé ». */
  has_active_room: boolean;
}

export interface MemberHistory {
  payments_count: number;
  has_room: boolean;
  has_any_meal: boolean;
}

export interface MemberListParams {
  country_id?: number;
  role?: MemberRole;
  search?: string;
  page?: number;
  page_size?: number;
  ids?: string[];
  unassigned?: boolean;
}

export interface MemberListResponse {
  data: MemberDTO[];
  total: number;
  page: number;
  page_size: number;
}

export interface MemberCountriesResponse {
  data: CountryDTO[];
}

export interface CreateMemberRequest {
  member_id: string;
  first_name: string;
  last_name: string;
  country_id: number;
  role: MemberRole;
}

export type UpdateMemberRequest = Partial<Omit<CreateMemberRequest, 'member_id'>>;

export interface CreateMemberResponse {
  member: MemberDTO;
  qr_ready: boolean;
  warning?: string;
}

export interface UpdateMemberResponse {
  member: MemberDTO;
}

export interface MemberDetailResponse {
  member: MemberDTO;
  history: MemberHistory;
}

export interface PublicUrlResponse {
  public_url: string;
  active: boolean;
}

export interface ImportValidRow {
  line: number;
  member_id: string;
  first_name: string;
  last_name: string;
  country_name: string;
  role: MemberRole;
}

export interface ImportErrorRow {
  line: number;
  column: string;
  message: string;
  raw_value: string;
}

export interface ImportDuplicateRow {
  line: number;
  member_id: string;
}

export interface ImportPreviewResponse {
  columns_detected: string[];
  format: 'A' | 'B';
  total_rows: number;
  valid_rows: ImportValidRow[];
  errors: ImportErrorRow[];
  duplicates_in_file: ImportDuplicateRow[];
  duplicates_in_db: ImportDuplicateRow[];
  warnings: string[];
  preview_token: string;
}

export interface ImportConfirmResponse {
  imported: number;
  skipped_errors: number;
  skipped_duplicates: number;
  qr_ready: number;
  qr_failed: Array<{ member_id: string; error: string }>;
  inserted_ids: string[];
}

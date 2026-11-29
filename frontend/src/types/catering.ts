import type { MemberRole } from './participant';

export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner'] as const;
export type MealType = (typeof MEAL_TYPES)[number];

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: 'Petit-déjeuner',
  lunch: 'Déjeuner',
  dinner: 'Dîner',
};

export interface CateringCountryDTO {
  id: number;
  name: string;
  iso2: string;
}

/** `member_id` = UUID interne, `member_code` = code fonctionnel KYO-XXX. */
export interface CateringMemberDTO {
  member_id: string;
  member_code: string;
  first_name: string;
  last_name: string;
  country: CateringCountryDTO | null;
  role: MemberRole;
}

export interface MealDistributionDTO {
  id: string;
  member_id: string;
  meal_date: string;
  meal: MealType;
  validated_at: string;
}

export interface ValidateMealRequest {
  member_id?: string;
  member_code?: string;
  meal_date: string;
  meal: MealType;
  notes?: string;
}

export interface ValidateMealResponse {
  status: 'validated';
  distribution: MealDistributionDTO;
  member: CateringMemberDTO;
}

/** Corps du 409 (aussi exposé à la racine par `errorHandler`). */
export interface AlreadyServedResponse {
  status: 'already_served';
  validated_at: string;
  validated_by_name: string;
  member: CateringMemberDTO;
}

export interface MealStatusResponse {
  member: CateringMemberDTO;
  meal_date: string;
  meal: MealType;
  status: 'not_distributed' | 'distributed';
  validated_at?: string;
  validated_by_name?: string;
}

export interface MealTotal {
  distributed: number;
  remaining: number;
  total_expected: number;
}

export type MealTotals = Record<MealType, MealTotal>;

export interface ReportedDistributionDTO extends MealDistributionDTO {
  member_code: string;
  first_name: string;
  last_name: string;
  country: CateringCountryDTO | null;
  role: MemberRole;
  validated_by_name: string;
}

export interface NotDistributedDTO extends CateringMemberDTO {}

export interface ReportPagination {
  page: number;
  page_size: number;
  total_distributed: number;
  total_not_distributed: number;
  total_pages: number;
}

export interface CateringReportResponse {
  date: string;
  totals: MealTotals;
  distributions?: ReportedDistributionDTO[];
  not_distributed?: NotDistributedDTO[];
  pagination?: ReportPagination;
}

export interface MealHistoryItem extends MealDistributionDTO {
  validated_by_name: string;
  notes: string | null;
}

export interface CateringHistoryResponse {
  member: CateringMemberDTO;
  from_date: string;
  to_date: string;
  distributions: MealHistoryItem[];
}

export interface ReportParams {
  date: string;
  meal?: MealType;
  role?: MemberRole;
  page?: number;
  page_size?: number;
}

export interface HistoryParams {
  member_id?: string;
  member_code?: string;
  from_date?: string;
  to_date?: string;
}

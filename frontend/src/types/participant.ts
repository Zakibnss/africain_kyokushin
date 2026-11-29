export const MEMBER_ROLES = [
  'athlete',
  'coach',
  'referee',
  'organizer',
  'vip',
  'doctor',
  'companion',
] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

export const PAYMENT_CODES = [
  'kata',
  'kumite',
  'accommodation',
  'technical_stage',
  'referee_stage',
] as const;

export type PaymentCode = (typeof PAYMENT_CODES)[number];

export type PaymentStatusValue = 'paid' | 'partial' | 'none' | 'not_applicable';
export type MealStatus = 'distributed' | 'not_distributed';

export interface ParticipantResponse {
  participant: {
    member_id: string;
    first_name: string;
    last_name: string;
    country: { name: string; iso2: string };
    role: MemberRole;
  };
  payments: Array<{ type: PaymentCode; status: PaymentStatusValue }>;
  meals_today: {
    date: string;
    breakfast: MealStatus;
    lunch: MealStatus;
    dinner: MealStatus;
  };
  accommodation: { block: string; room: string } | null;
}

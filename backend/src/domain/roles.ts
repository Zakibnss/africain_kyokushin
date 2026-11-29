export const APP_ROLES = [
  'admin',
  'member_manager',
  'accommodation_manager',
  'catering_manager',
  'cashier',
  'finance_manager',
] as const;

export type AppRole = (typeof APP_ROLES)[number];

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

export const PAYMENT_TYPE_CODES = [
  'kata',
  'kumite',
  'accommodation',
  'technical_stage',
  'referee_stage',
] as const;

export type PaymentTypeCode = (typeof PAYMENT_TYPE_CODES)[number];

export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner'] as const;
export type MealType = (typeof MEAL_TYPES)[number];

/** Ordre de redirection par défaut (partagé avec le frontend par convention). */
export const ROLE_PRIORITY: AppRole[] = [
  'admin',
  'member_manager',
  'catering_manager',
  'accommodation_manager',
  'cashier',
  'finance_manager',
];

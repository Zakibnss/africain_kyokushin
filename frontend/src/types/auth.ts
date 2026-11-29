export const APP_ROLES = [
  'admin',
  'member_manager',
  'accommodation_manager',
  'catering_manager',
  'cashier',
  'finance_manager',
] as const;

export type AppRole = (typeof APP_ROLES)[number];

export interface AuthUser {
  id: string;
  email: string | undefined;
  display_name: string | null;
  roles: AppRole[];
  is_active: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number | null;
  user: AuthUser;
}

export interface MeResponse {
  user: AuthUser;
}

export const ROLE_HOME: Record<AppRole, string> = {
  admin: '/admin/users',
  member_manager: '/members',
  accommodation_manager: '/accommodation',
  catering_manager: '/catering',
  cashier: '/payments',
  finance_manager: '/accounting',
};

export const ROLE_PRIORITY: AppRole[] = [
  'admin',
  'member_manager',
  'catering_manager',
  'accommodation_manager',
  'cashier',
  'finance_manager',
];

export function homeForRoles(roles: AppRole[]): string | null {
  for (const role of ROLE_PRIORITY) {
    if (roles.includes(role)) return ROLE_HOME[role];
  }
  return null;
}

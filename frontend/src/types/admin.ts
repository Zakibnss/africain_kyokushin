import type { AppRole } from './auth';

export interface AdminUser {
  id: string;
  email: string | undefined;
  display_name: string | null;
  is_active: boolean;
  roles: AppRole[];
  created_at: string;
  last_sign_in_at: string | null;
}

export interface AdminUsersResponse {
  users: AdminUser[];
  total: number;
  page: number;
  per_page: number;
}

export interface CreateUserRequest {
  email: string;
  password: string;
  display_name: string;
  roles: AppRole[];
}

export interface UpdateRolesRequest {
  roles: AppRole[];
}

export interface UpdateStatusRequest {
  is_active: boolean;
}

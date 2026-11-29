import { api } from './authService';
import type {
  AdminUser,
  AdminUsersResponse,
  CreateUserRequest,
  UpdateRolesRequest,
  UpdateStatusRequest,
} from '../types/admin';
import type { AppRole } from '../types/auth';

interface UserResponse {
  user: AdminUser;
}

export const adminService = {
  async listUsers(params: {
    page: number;
    per_page: number;
    search?: string;
  }): Promise<AdminUsersResponse> {
    const { data } = await api.get<AdminUsersResponse>('/admin/users', { params });
    return data;
  },

  async createUser(payload: CreateUserRequest): Promise<AdminUser> {
    const { data } = await api.post<UserResponse>('/admin/users', payload);
    return data.user;
  },

  async updateRoles(userId: string, roles: AppRole[]): Promise<AdminUser> {
    const body: UpdateRolesRequest = { roles };
    const { data } = await api.patch<UserResponse>(`/admin/users/${userId}/roles`, body);
    return data.user;
  },

  async updateStatus(userId: string, isActive: boolean): Promise<AdminUser> {
    const body: UpdateStatusRequest = { is_active: isActive };
    const { data } = await api.patch<UserResponse>(`/admin/users/${userId}/status`, body);
    return data.user;
  },

  async listRoles(): Promise<AppRole[]> {
    const { data } = await api.get<{ roles: AppRole[] }>('/admin/roles');
    return data.roles;
  },
};

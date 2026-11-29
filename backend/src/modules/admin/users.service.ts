import type { User } from '@supabase/supabase-js';
import type { AppRole } from '../../domain/roles';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError } from '../../types/errors';

export interface AdminUserView {
  id: string;
  email: string | undefined;
  display_name: string | null;
  is_active: boolean;
  roles: AppRole[];
  created_at: string;
  last_sign_in_at: string | null;
}

interface ProfileRow {
  user_id: string;
  display_name: string | null;
  is_active: boolean;
  created_at: string;
}

const chunk = <T>(items: T[], size: number): T[][] => {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
};

/** Liste exhaustive des comptes Auth (pagination GoTrue, sans hash ni token). */
export async function listAllAuthUsers(): Promise<User[]> {
  const users: User[] = [];
  const perPage = 200;

  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new AppError(500, 'database_error', 'Impossible de lister les utilisateurs.');
    }
    const batch = data?.users ?? [];
    users.push(...batch);
    if (batch.length < perPage) {
      break;
    }
  }

  return users;
}

export async function loadProfiles(userIds: string[]): Promise<Map<string, ProfileRow>> {
  const map = new Map<string, ProfileRow>();
  for (const ids of chunk(userIds, 100)) {
    if (ids.length === 0) continue;
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('user_id, display_name, is_active, created_at')
      .in('user_id', ids);

    if (error) {
      throw new AppError(500, 'database_error', 'Impossible de charger les profils.');
    }
    for (const row of data ?? []) {
      map.set(row.user_id, row as ProfileRow);
    }
  }
  return map;
}

export async function loadRolesByUser(userIds: string[]): Promise<Map<string, AppRole[]>> {
  const map = new Map<string, AppRole[]>();
  for (const ids of chunk(userIds, 100)) {
    if (ids.length === 0) continue;
    const { data, error } = await supabaseAdmin
      .from('user_roles')
      .select('user_id, role')
      .in('user_id', ids);

    if (error) {
      throw new AppError(500, 'database_error', 'Impossible de charger les rôles.');
    }
    for (const row of data ?? []) {
      const list = map.get(row.user_id) ?? [];
      list.push(row.role as AppRole);
      map.set(row.user_id, list);
    }
  }
  return map;
}

export async function getAuthUser(userId: string): Promise<User> {
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error || !data.user) {
    throw new AppError(404, 'user_not_found', 'Utilisateur introuvable.');
  }
  return data.user;
}

export async function getProfile(userId: string): Promise<ProfileRow> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('user_id, display_name, is_active, created_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) {
    throw new AppError(404, 'user_not_found', 'Utilisateur introuvable.');
  }
  return data as ProfileRow;
}

export async function getRoles(userId: string): Promise<AppRole[]> {
  const { data, error } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', userId);

  if (error) {
    throw new AppError(500, 'database_error', 'Impossible de charger les rôles.');
  }
  return (data ?? []).map((row) => row.role as AppRole);
}

export async function countActiveAdmins(): Promise<number> {
  const { data: admins, error: rolesError } = await supabaseAdmin
    .from('user_roles')
    .select('user_id')
    .eq('role', 'admin');

  if (rolesError) {
    throw new AppError(500, 'database_error', 'Impossible de compter les administrateurs.');
  }

  const ids = (admins ?? []).map((row) => row.user_id);
  if (ids.length === 0) return 0;

  const { count, error: profilesError } = await supabaseAdmin
    .from('profiles')
    .select('user_id', { count: 'exact', head: true })
    .in('user_id', ids)
    .eq('is_active', true);

  if (profilesError) {
    throw new AppError(500, 'database_error', 'Impossible de compter les administrateurs actifs.');
  }
  return count ?? 0;
}

export function toAdminUserView(
  user: User,
  profile: ProfileRow | undefined,
  roles: AppRole[],
): AdminUserView {
  return {
    id: user.id,
    email: user.email,
    display_name: profile?.display_name ?? null,
    is_active: profile?.is_active ?? false,
    roles,
    created_at: user.created_at ?? profile?.created_at ?? new Date().toISOString(),
    last_sign_in_at: user.last_sign_in_at ?? null,
  };
}

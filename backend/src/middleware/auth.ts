import type { Request, RequestHandler } from 'express';
import type { AppRole } from '../domain/roles';
import { supabaseAdmin } from '../services/supabaseAdmin';
import { forbidden, unauthorized } from '../types/errors';

export interface AuthenticatedUser {
  id: string;
  email: string | undefined;
  display_name: string | null;
  roles: AppRole[];
}

/** Renvoie l'utilisateur authentifié par le middleware, ou lève une 401. */
export function currentUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw unauthorized('unauthorized', 'Authentification requise.');
  }
  return req.user;
}

export const authenticate: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.header('Authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) {
      throw unauthorized('unauthorized', 'Bearer token manquant.');
    }

    const { data, error } = await supabaseAdmin.auth.getUser(match[1]!);
    if (error || !data.user) {
      throw unauthorized('invalid_token', 'Token invalide ou expiré.');
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('user_id, display_name, is_active')
      .eq('user_id', data.user.id)
      .maybeSingle();

    if (profileError) {
      throw new Error('Impossible de charger le profil.');
    }
    if (!profile || profile.is_active !== true) {
      throw forbidden('account_disabled', 'Compte désactivé.');
    }

    const { data: roleRows, error: rolesError } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', data.user.id);

    if (rolesError) {
      throw new Error('Impossible de charger les rôles.');
    }

    req.user = {
      id: data.user.id,
      email: data.user.email,
      display_name: profile.display_name ?? null,
      roles: (roleRows ?? []).map((row) => row.role as AppRole),
    };

    next();
  } catch (err) {
    next(err);
  }
};

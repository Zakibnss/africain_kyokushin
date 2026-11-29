import { createHmac } from 'node:crypto';
import type { User } from '@supabase/supabase-js';
import { env } from '../config/env';
import type { AppRole } from '../domain/roles';
import { supabaseAdmin } from './supabaseAdmin';

export interface Identity {
  id: string;
  email: string | undefined;
  display_name: string | null;
  roles: AppRole[];
  is_active: boolean;
}

/** Charge profil + rôles d'un utilisateur (service_role, sans RLS). */
export async function loadIdentity(user: User): Promise<Identity | null> {
  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('display_name, is_active')
    .eq('user_id', user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return null;
  }

  const { data: roleRows, error: rolesError } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', user.id);

  if (rolesError) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
    display_name: profile.display_name ?? null,
    roles: (roleRows ?? []).map((row) => row.role as AppRole),
    is_active: profile.is_active,
  };
}

/** Invalide globalement la session associée à un access token. */
export async function signOutAccessToken(accessToken: string): Promise<void> {
  const { error } = await supabaseAdmin.auth.admin.signOut(accessToken, 'global');
  if (error) {
    console.error('[auth] SignOut impossible :', error.message);
  }
}

/**
 * Déconnecte toutes les sessions d'un utilisateur (scope global).
 * Le token de bootstrap est signé avec SUPABASE_JWT_SECRET, uniquement côté
 * backend ; il n'est jamais journalisé ni renvoyé au client.
 */
export async function signOutUserEverywhere(userId: string): Promise<void> {
  try {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({
        aud: 'authenticated',
        role: 'authenticated',
        sub: userId,
        iat: now,
        exp: now + 60,
        iss: env.SUPABASE_URL,
      }),
    ).toString('base64url');
    const signingInput = `${header}.${payload}`;
    const signature = createHmac('sha256', env.SUPABASE_JWT_SECRET)
      .update(signingInput)
      .digest('base64url');

    await signOutAccessToken(`${signingInput}.${signature}`);
  } catch (err) {
    // Best effort : le contrôle profiles.is_active du middleware refuse
    // déjà toute requête, même avec un JWT encore valide.
    console.error('[auth] Déconnexion globale impossible :', err instanceof Error ? err.message : 'erreur inconnue');
  }
}

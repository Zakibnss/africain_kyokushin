import { Router } from 'express';
import { z } from 'zod';
import { loginRateLimiter } from '../../config/security';
import { authenticate, currentUser } from '../../middleware/auth';
import { logAudit } from '../../services/audit.service';
import { loadIdentity, signOutAccessToken } from '../../services/auth.service';
import { supabaseAnon } from '../../services/supabaseAnon';
import { forbidden, unauthorized } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

authRouter.post(
  '/login',
  loginRateLimiter,
  asyncHandler(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const { data, error } = await supabaseAnon.auth.signInWithPassword({
      email: body.email,
      password: body.password,
    });

    if (error || !data.session || !data.user) {
      throw unauthorized('invalid_credentials', 'Email ou mot de passe incorrect.');
    }

    const identity = await loadIdentity(data.user);
    if (!identity || !identity.is_active) {
      await signOutAccessToken(data.session.access_token);
      throw unauthorized('account_disabled', 'Votre compte a été désactivé.');
    }
    if (identity.roles.length === 0) {
      await signOutAccessToken(data.session.access_token);
      throw forbidden('no_role_assigned', 'Aucun rôle attribué à votre compte.');
    }

    await logAudit({
      actorId: identity.id,
      action: 'auth_login',
      entityTable: 'auth.users',
      entityId: identity.id,
      details: { method: 'password' },
    });

    res.json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
      user: identity,
    });
  }),
);

authRouter.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const token = /^Bearer\s+(.+)$/i.exec(req.header('Authorization') ?? '')?.[1];
    if (token) {
      await signOutAccessToken(token);
    }

    await logAudit({
      actorId: user.id,
      action: 'auth_logout',
      entityTable: 'auth.users',
      entityId: user.id,
    });

    res.status(204).end();
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    res.json({ user: { ...user, is_active: true } });
  }),
);

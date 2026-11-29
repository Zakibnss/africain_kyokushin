import { Router } from 'express';
import { z } from 'zod';
import { APP_ROLES } from '../../domain/roles';
import { authenticate, currentUser } from '../../middleware/auth';
import { requireRole } from '../../middleware/requireRole';
import { logAudit } from '../../services/audit.service';
import { signOutUserEverywhere } from '../../services/auth.service';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError, conflict, notFound } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';
import {
  countActiveAdmins,
  getAuthUser,
  getProfile,
  getRoles,
  listAllAuthUsers,
  loadProfiles,
  loadRolesByUser,
  toAdminUserView,
} from './users.service';

export const adminRouter = Router();

adminRouter.use(authenticate, requireRole('admin'));

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
});

const createUserSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
  display_name: z.string().trim().min(1).max(120),
  roles: z.array(z.enum(APP_ROLES)).min(1),
});

const uuidSchema = z.uuid();

const rolesBodySchema = z.object({
  roles: z.array(z.enum(APP_ROLES)),
});

const statusBodySchema = z.object({
  is_active: z.boolean(),
});

adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const query = listQuerySchema.parse(req.query);
    const authUsers = await listAllAuthUsers();
    const profiles = await loadProfiles(authUsers.map((user) => user.id));
    const rolesByUser = await loadRolesByUser(authUsers.map((user) => user.id));

    const search = query.search?.toLowerCase();
    const matching = authUsers.filter((user) => {
      if (!search) return true;
      const name = profiles.get(user.id)?.display_name ?? '';
      return (
        (user.email ?? '').toLowerCase().includes(search) || name.toLowerCase().includes(search)
      );
    });

    matching.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
    const start = (query.page - 1) * query.per_page;
    const pageUsers = matching.slice(start, start + query.per_page);

    res.json({
      users: pageUsers.map((user) =>
        toAdminUserView(user, profiles.get(user.id), rolesByUser.get(user.id) ?? []),
      ),
      total: matching.length,
      page: query.page,
      per_page: query.per_page,
    });
  }),
);

adminRouter.post(
  '/users',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = createUserSchema.parse(req.body);

    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: body.email,
      password: body.password,
      email_confirm: true,
      user_metadata: { display_name: body.display_name },
    });

    if (createError || !created.user) {
      const message = createError?.message ?? '';
      if (/already|registered|exists/i.test(message)) {
        throw conflict('email_exists', 'Un compte existe déjà avec cet email.');
      }
      throw new AppError(500, 'user_creation_failed', 'Impossible de créer le compte.');
    }

    const userId = created.user.id;
    let { error: profileError } = await supabaseAdmin.from('profiles').insert({
      user_id: userId,
      display_name: body.display_name,
      is_active: true,
    });

    if (!profileError) {
      const { error: rolesError } = await supabaseAdmin.from('user_roles').insert(
        body.roles.map((role) => ({
          user_id: userId,
          role,
          created_by: actor.id,
        })),
      );
      if (rolesError) {
        profileError = rolesError;
      }
    }

    if (profileError) {
      // Rollback manuel : suppression du compte Auth créé partiellement.
      await supabaseAdmin.auth.admin.deleteUser(userId);
      throw new AppError(500, 'user_creation_failed', 'Impossible de finaliser le compte.');
    }

    const view = toAdminUserView(
      created.user,
      {
        user_id: userId,
        display_name: body.display_name,
        is_active: true,
        created_at: created.user.created_at ?? new Date().toISOString(),
      },
      body.roles,
    );

    await logAudit({
      actorId: actor.id,
      action: 'admin_user_created',
      entityTable: 'auth.users',
      entityId: userId,
      details: { email: body.email, roles: body.roles },
    });

    res.status(201).json({ user: view });
  }),
);

adminRouter.patch(
  '/users/:id/roles',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const userId = uuidSchema.parse(req.params.id);
    const { roles } = rolesBodySchema.parse(req.body);

    const profile = await getProfile(userId);
    const currentRoles = await getRoles(userId);
    if (currentRoles.includes('admin') && profile.is_active && !roles.includes('admin')) {
      if ((await countActiveAdmins()) <= 1) {
        throw conflict('last_admin', 'Impossible de retirer le rôle du dernier administrateur actif.');
      }
    }

    await getAuthUser(userId);

    const { error: deleteError } = await supabaseAdmin
      .from('user_roles')
      .delete()
      .eq('user_id', userId);
    if (deleteError) {
      throw new AppError(500, 'database_error', 'Impossible de remplacer les rôles.');
    }

    if (roles.length > 0) {
      const { error: insertError } = await supabaseAdmin.from('user_roles').insert(
        roles.map((role) => ({ user_id: userId, role, created_by: actor.id })),
      );
      if (insertError) {
        // Rollback manuel : on restaure les rôles précédents si l'insert échoue.
        if (currentRoles.length > 0) {
          await supabaseAdmin.from('user_roles').insert(
            currentRoles.map((role) => ({ user_id: userId, role, created_by: actor.id })),
          );
        }
        throw new AppError(500, 'database_error', 'Impossible d\'enregistrer les rôles.');
      }
    }

    const view = toAdminUserView(await getAuthUser(userId), profile, roles);
    await logAudit({
      actorId: actor.id,
      action: 'admin_user_roles_updated',
      entityTable: 'user_roles',
      entityId: userId,
      details: { roles },
    });

    res.json({ user: view });
  }),
);

adminRouter.patch(
  '/users/:id/status',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const userId = uuidSchema.parse(req.params.id);
    const { is_active } = statusBodySchema.parse(req.body);

    const profile = await getProfile(userId);
    const roles = await getRoles(userId);

    if (!is_active && profile.is_active && roles.includes('admin')) {
      if ((await countActiveAdmins()) <= 1) {
        throw conflict('last_admin', 'Impossible de désactiver le dernier administrateur actif.');
      }
    }

    const { error: updateError } = await supabaseAdmin
      .from('profiles')
      .update({ is_active })
      .eq('user_id', userId);
    if (updateError) {
      throw new AppError(500, 'database_error', 'Impossible de changer le statut du compte.');
    }

    if (!is_active) {
      await signOutUserEverywhere(userId);
    }

    const view = toAdminUserView(await getAuthUser(userId), { ...profile, is_active }, roles);
    await logAudit({
      actorId: actor.id,
      action: 'admin_user_status_changed',
      entityTable: 'profiles',
      entityId: userId,
      details: { is_active },
    });

    res.json({ user: view });
  }),
);

adminRouter.get(
  '/roles',
  asyncHandler(async (_req, res) => {
    res.json({ roles: APP_ROLES });
  }),
);

// Garde-fou : toute autre route /api/admin/* nécessite déjà le rôle admin.
adminRouter.use((_req, _res, next) => {
  next(notFound('not_found', 'Route admin inconnue.'));
});

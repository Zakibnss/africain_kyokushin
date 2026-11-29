import type { RequestHandler } from 'express';
import type { AppRole } from '../domain/roles';
import { currentUser } from './auth';

/** Autorise l'accès si l'utilisateur possède AU MOINS UN des rôles donnés. */
export function requireRole(...roles: AppRole[]): RequestHandler {
  return (req, _res, next) => {
    try {
      const user = currentUser(req);
      if (!roles.some((role) => user.roles.includes(role))) {
        _res.status(403).json({ error: 'forbidden', required: roles });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Alias explicite pour les listes de rôles. */
export function requireAnyRole(roles: AppRole[]): RequestHandler {
  return requireRole(...roles);
}

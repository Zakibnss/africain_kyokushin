import type { AppRole } from '../domain/roles';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string | undefined;
        display_name: string | null;
        roles: AppRole[];
      };
    }
  }
}

export {};

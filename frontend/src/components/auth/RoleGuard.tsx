import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { homeForRoles, type AppRole } from '../../types/auth';

export function RoleGuard({
  roles,
  children,
}: {
  roles: AppRole[];
  children: ReactNode;
}): React.JSX.Element {
  const { user, hasAnyRole } = useAuth();

  if (!hasAnyRole(roles)) {
    const home = homeForRoles(user?.roles ?? []);
    return <Navigate to={home ?? '/'} replace />;
  }

  return <>{children}</>;
}

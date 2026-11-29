import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authService, getAccessToken } from '../services/authService';
import type { AppRole, AuthUser, LoginRequest, LoginResponse } from '../types/auth';

interface AuthContextValue {
  user: AuthUser | null;
  roles: AppRole[];
  isLoading: boolean;
  login: (payload: LoginRequest) => Promise<LoginResponse>;
  logout: () => Promise<void>;
  hasRole: (role: AppRole) => boolean;
  hasAnyRole: (roles: AppRole[]) => boolean;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (!getAccessToken()) {
      setIsLoading(false);
      return () => {
        active = false;
      };
    }

    authService
      .getMe()
      .then((me) => {
        if (active) setUser(me);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (payload: LoginRequest): Promise<LoginResponse> => {
    const response = await authService.login(payload);
    setUser(response.user);
    return response;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await authService.logout();
    } catch {
      // Déconnexion locale même si le backend est injoignable.
    } finally {
      setUser(null);
    }
  }, []);

  const hasRole = useCallback((role: AppRole): boolean => !!user?.roles.includes(role), [user]);

  const hasAnyRole = useCallback(
    (required: AppRole[]): boolean => !!user?.roles.some((role) => required.includes(role)),
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ user, roles: user?.roles ?? [], isLoading, login, logout, hasRole, hasAnyRole }),
    [user, isLoading, login, logout, hasRole, hasAnyRole],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

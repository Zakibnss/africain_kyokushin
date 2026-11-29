import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

function LoadingScreen(): React.JSX.Element {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="flex items-center gap-3 text-slate-600">
        <span className="size-5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
        Chargement de votre session…
      </div>
    </div>
  );
}

export function ProtectedRoute({ children }: { children: ReactNode }): React.JSX.Element {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <LoadingScreen />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (!user.is_active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-rose-700">Compte désactivé</h1>
          <p className="mt-2 text-sm text-slate-600">
            Votre compte a été désactivé. Contactez l'administrateur.
          </p>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

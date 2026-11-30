import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import type { AppRole } from '../types/auth';

const NAV_ITEMS: Array<{ label: string; to: string; roles: AppRole[] }> = [
  { label: 'Utilisateurs', to: '/admin/users', roles: ['admin'] },
  { label: 'QR Codes', to: '/admin/qr-codes', roles: ['admin'] },
  { label: 'Membres', to: '/members', roles: ['admin', 'member_manager'] },
  { label: 'Hébergement', to: '/accommodation', roles: ['admin', 'accommodation_manager'] },
  {
    label: 'Restauration',
    to: '/catering',
    roles: ['admin', 'catering_manager', 'finance_manager'],
  },
  { label: 'Paiements', to: '/payments', roles: ['admin', 'cashier', 'finance_manager'] },
  {
    label: 'Payment Status',
    to: '/payment-status',
    roles: ['admin', 'cashier', 'finance_manager', 'member_manager'],
  },
  {
    label: 'Rapports',
    to: '/reports',
    roles: ['admin', 'cashier', 'finance_manager'],
  },
  { label: 'Reçus', to: '/receipts', roles: ['admin', 'cashier', 'finance_manager'] },
  {
    label: 'Comptabilité',
    to: '/accounting',
    roles: ['admin', 'finance_manager', 'cashier'],
  },
];

function AppNav(): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const { pathname } = useLocation();
  const items = NAV_ITEMS.filter((item) => hasAnyRole(item.roles));
  if (items.length === 0) return <></>;

  return (
    <nav className="border-t border-slate-100 bg-white" aria-label="Navigation principale">
      <div className="mx-auto flex max-w-6xl flex-wrap gap-1 px-6 py-2">
        {items.map((item) => {
          const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={clsx(
                'rounded-lg px-3 py-1.5 text-sm font-medium',
                active
                  ? 'bg-orange-50 text-orange-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function PageShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-orange-600">
              Kyokushin Event Manager
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          </div>
          {actions}
        </div>
      </header>
      <AppNav />
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}

export function Spinner({ label = 'Chargement…' }: { label?: string }): React.JSX.Element {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="size-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
      {label}
    </span>
  );
}

export type ToastKind = 'success' | 'error';
export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

export function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}): React.JSX.Element {
  return (
    <div className="pointer-events-none fixed right-5 top-5 z-50 flex w-80 flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={clsx(
            'pointer-events-auto rounded-xl border px-4 py-3 text-sm shadow-lg',
            toast.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800',
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <span>{toast.message}</span>
            <button
              type="button"
              className="font-bold opacity-60 hover:opacity-100"
              onClick={() => onDismiss(toast.id)}
              aria-label="Fermer la notification"
            >
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function PlaceholderPage({ title }: { title: string }): React.JSX.Element {
  return (
    <PageShell title={title} subtitle="Module métier">
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="text-lg font-medium text-slate-700">Module en préparation</p>
        <p className="mt-2 text-sm text-slate-500">
          Cette page sera implémentée lors d'une phase ultérieure.
        </p>
      </div>
    </PageShell>
  );
}

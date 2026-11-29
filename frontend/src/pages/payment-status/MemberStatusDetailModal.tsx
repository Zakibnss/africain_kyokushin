import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Spinner } from '../../components/ui';
import { accommodationService } from '../../services/accommodationService';
import { cateringService } from '../../services/cateringService';
import { MEAL_LABELS, MEAL_TYPES } from '../../types/catering';
import { MEMBER_ROLE_LABELS } from '../../types/member';
import { formatAmount, type MemberPaymentStatusDTO, type PaymentStatusRow } from '../../types/payment';
import { apiMessage } from '../../utils/apiMessage';
import {
  GLOBAL_STATUS_LABELS,
  GLOBAL_STATUS_STYLES,
  PAYMENT_TYPE_COLORS,
  TYPE_LEGEND_LABELS,
  TYPE_ORDER,
} from './constants';
import { TypeStatusBadge } from './TypeStatusBadge';

type TabId = 'payments' | 'meals' | 'accommodation';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'payments', label: 'Paiements' },
  { id: 'meals', label: 'Repas du jour' },
  { id: 'accommodation', label: 'Hébergement' },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Date courante en Africa/Algiers, au format AAAA-MM-JJ attendu par l'API. */
function algiersToday(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Algiers',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string): string => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function statusById(row: PaymentStatusRow): Map<string, MemberPaymentStatusDTO> {
  return new Map(row.by_type.map((status) => [status.payment_type, status]));
}

export function MemberStatusDetailModal({
  member,
  onClose,
}: {
  member: PaymentStatusRow;
  onClose: () => void;
}): React.JSX.Element {
  const [tab, setTab] = useState<TabId>('payments');
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const today = useMemo(algiersToday, []);
  const byType = useMemo(() => statusById(member), [member]);
  const globalStyle = GLOBAL_STATUS_STYLES[member.global_status];

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [onClose]);

  const mealsQuery = useQuery({
    queryKey: ['catering', 'history', member.member_id, today],
    queryFn: () =>
      cateringService.history({ member_id: member.member_id, from_date: today, to_date: today }),
    enabled: tab === 'meals',
  });

  const accommodationQuery = useQuery({
    queryKey: ['accommodation', 'member', member.member_id],
    queryFn: () => accommodationService.member(member.member_id),
    enabled: tab === 'accommodation',
  });

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next = (index + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
    setTab(TABS[next].id);
    document.getElementById(`payment-status-tab-${TABS[next].id}`)?.focus();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 print:hidden"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-status-modal-title"
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-6">
          <div>
            <h2 id="payment-status-modal-title" className="text-xl font-semibold text-slate-900">
              {member.first_name} {member.last_name}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {member.member_code} · {member.country?.name ?? '—'} ·{' '}
              {MEMBER_ROLE_LABELS[member.role]}
            </p>
            <span
              role="status"
              aria-label={`Statut global : ${GLOBAL_STATUS_LABELS[member.global_status]}`}
              style={{ backgroundColor: globalStyle.background, color: globalStyle.text }}
              className="mt-3 inline-flex rounded-full px-3 py-1 text-xs font-semibold"
            >
              {GLOBAL_STATUS_LABELS[member.global_status]}
            </span>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Fermer le détail du membre"
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Fermer
          </button>
        </div>

        <div className="border-b border-slate-100 px-6">
          <div role="tablist" aria-label="Détail du membre" className="flex gap-1">
            {TABS.map((item, index) => (
              <button
                key={item.id}
                id={`payment-status-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                aria-controls={`payment-status-panel-${item.id}`}
                tabIndex={tab === item.id ? 0 : -1}
                onClick={() => setTab(item.id)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
                className={`-mb-px border-b-2 px-3 py-3 text-sm font-medium ${
                  tab === item.id
                    ? 'border-orange-600 text-orange-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6">
          {tab === 'payments' && (
            <div role="tabpanel" id="payment-status-panel-payments" aria-labelledby="payment-status-tab-payments">
              <div className="grid gap-3 sm:grid-cols-2">
                {TYPE_ORDER.map((code) => {
                  const status = byType.get(code);
                  const colors = PAYMENT_TYPE_COLORS[code];
                  const percent =
                    status && status.amount_expected > 0
                      ? Math.min(100, Math.round((status.amount_paid / status.amount_expected) * 100))
                      : 0;
                  return (
                    <div key={code} className="rounded-xl border border-slate-200 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                          <span
                            aria-hidden="true"
                            style={{ backgroundColor: colors.legend }}
                            className="size-3 rounded-full"
                          />
                          {TYPE_LEGEND_LABELS[code].split(' :')[0]}
                        </span>
                        <TypeStatusBadge code={code} status={status} />
                      </div>
                      <p className="mt-3 text-sm text-slate-600">
                        {status
                          ? `${formatAmount(status.amount_paid)} / ${formatAmount(status.amount_expected)}`
                          : 'Type non affiché (filtre actif)'}
                      </p>
                      <div
                        role="progressbar"
                        aria-label={`Progression ${TYPE_LEGEND_LABELS[code].split(' :')[0]}`}
                        aria-valuenow={percent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
                      >
                        <div
                          style={{ width: `${percent}%`, backgroundColor: colors.badge }}
                          className="h-full rounded-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-sm text-slate-700">
                  Total payé : <strong>{formatAmount(member.total_paid)}</strong> · Attendu :{' '}
                  <strong>{member.total_expected > 0 ? formatAmount(member.total_expected) : '—'}</strong>
                </p>
                <Link
                  to={`/payments/member/${encodeURIComponent(member.member_id)}`}
                  className="text-sm font-semibold text-orange-700 hover:underline"
                >
                  Voir l’historique détaillé →
                </Link>
              </div>
            </div>
          )}

          {tab === 'meals' && (
            <div role="tabpanel" id="payment-status-panel-meals" aria-labelledby="payment-status-tab-meals">
              <p className="mb-3 text-sm text-slate-500">Repas du {today} (Africa/Algiers).</p>
              {mealsQuery.isLoading && <Spinner label="Chargement des repas…" />}
              {mealsQuery.isError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  Historique indisponible : {apiMessage(mealsQuery.error)}
                </p>
              )}
              {mealsQuery.data && (
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Repas</th>
                      <th className="px-3 py-2">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {MEAL_TYPES.map((meal) => {
                      const served = mealsQuery.data!.distributions.some((item) => item.meal === meal);
                      return (
                        <tr key={meal}>
                          <td className="px-3 py-2">{MEAL_LABELS[meal]}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-1 text-xs font-semibold ${
                                served ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {served ? 'Distribué' : 'Non distribué'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === 'accommodation' && (
            <div
              role="tabpanel"
              id="payment-status-panel-accommodation"
              aria-labelledby="payment-status-tab-accommodation"
            >
              {accommodationQuery.isLoading && <Spinner label="Chargement de l’hébergement…" />}
              {accommodationQuery.isError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  Hébergement indisponible : {apiMessage(accommodationQuery.error)}
                </p>
              )}
              {accommodationQuery.data && (
                <div className="rounded-xl border border-slate-200 p-4 text-sm text-slate-700">
                  {accommodationQuery.data.current ? (
                    <>
                      <p className="font-semibold text-slate-900">Affectation active</p>
                      <p className="mt-2">
                        Bloc {accommodationQuery.data.current.block.name} · Chambre{' '}
                        {accommodationQuery.data.current.room.room_number}
                      </p>
                    </>
                  ) : (
                    <p>Aucune affectation active.</p>
                  )}
                  <Link
                    to={`/accommodation/member/${
                      UUID_RE.test(member.member_id)
                        ? encodeURIComponent(member.member_id)
                        : encodeURIComponent(member.member_code)
                    }`}
                    className="mt-4 inline-block font-semibold text-orange-700 hover:underline"
                  >
                    Voir l’hébergement détaillé →
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

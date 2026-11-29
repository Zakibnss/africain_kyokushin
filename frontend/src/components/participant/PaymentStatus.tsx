import clsx from 'clsx';
import { PAYMENT_CODES, type PaymentCode, type PaymentStatusValue } from '../../types/participant';

const STATUS_LABELS: Record<PaymentStatusValue, string> = {
  paid: 'Payé',
  partial: 'Partiel',
  none: 'Non payé',
  not_applicable: 'Non applicable',
};

const STATUS_COLORS: Record<PaymentStatusValue, string> = {
  paid: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  partial: 'bg-orange-50 text-orange-700 ring-orange-200',
  none: 'bg-rose-50 text-rose-700 ring-rose-200',
  not_applicable: 'bg-slate-100 text-slate-600 ring-slate-200',
};

const TYPE_LABELS: Record<PaymentCode, string> = {
  kata: 'Kata',
  kumite: 'Kumite',
  accommodation: 'Hébergement',
  technical_stage: 'Stage technique',
  referee_stage: 'Stage arbitres',
};

export function PaymentStatus({
  payments,
}: {
  payments: Array<{ type: PaymentCode; status: PaymentStatusValue }>;
}): React.JSX.Element {
  const byType = new Map(payments.map((payment) => [payment.type, payment.status]));

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        A. Paiements
      </h2>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {PAYMENT_CODES.map((code) => {
          const status = byType.get(code) ?? 'not_applicable';
          return (
            <div
              key={code}
              aria-label={`${TYPE_LABELS[code]} : ${STATUS_LABELS[status]}`}
              className="rounded-xl border border-slate-100 bg-slate-50 p-3"
            >
              <p className="text-xs font-medium text-slate-600">{TYPE_LABELS[code]}</p>
              <span
                className={clsx(
                  'mt-2 inline-block rounded-full px-2.5 py-1 text-xs font-semibold ring-1',
                  STATUS_COLORS[status],
                )}
              >
                {STATUS_LABELS[status]}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

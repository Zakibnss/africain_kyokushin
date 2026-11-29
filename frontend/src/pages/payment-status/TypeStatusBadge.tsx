import type { CSSProperties } from 'react';
import { formatAmount, PAYMENT_TYPE_LABELS, type MemberPaymentStatusDTO } from '../../types/payment';
import type { PaymentCode } from '../../types/participant';
import { PAYMENT_TYPE_COLORS, TYPE_STATUS_LABELS } from './constants';

/**
 * Badge d'un type pour un membre. Le libellé textuel est la source première
 * d'information ; la couleur ne fait que le renforcer (daltonisme / N&B).
 */
export function TypeStatusBadge({
  code,
  status,
}: {
  code: PaymentCode;
  status?: MemberPaymentStatusDTO;
}): React.JSX.Element {
  const name = PAYMENT_TYPE_LABELS[code];
  if (!status) {
    return (
      <span
        role="status"
        aria-label={`${name} : non affiché (filtre de type)`}
        className="inline-flex rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-400"
      >
        —
      </span>
    );
  }

  const colors = PAYMENT_TYPE_COLORS[code];
  const label = TYPE_STATUS_LABELS[status.status];
  let style: CSSProperties;
  if (status.status === 'paid') {
    style = { backgroundColor: colors.badge, color: colors.text };
  } else if (status.status === 'partial') {
    style = { backgroundColor: colors.partialBackground, color: colors.partialText };
  } else {
    style = {
      backgroundColor: status.status === 'none' ? '#f1f5f9' : '#e2e8f0',
      color: status.status === 'none' ? '#64748b' : '#94a3b8',
    };
  }

  const detail =
    status.amount_expected > 0
      ? `${formatAmount(status.amount_paid)} payés sur ${formatAmount(status.amount_expected)} attendus`
      : label;

  return (
    <span
      role="status"
      aria-label={`${name} : ${label}`}
      title={detail}
      style={style}
      className="inline-flex min-w-16 justify-center rounded-md px-2 py-1 text-center text-xs font-semibold"
    >
      {label}
    </span>
  );
}

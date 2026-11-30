import clsx from 'clsx';
import type { MemberDTO } from '../../types/member';

export function QrStatusBadge({
  member,
}: {
  member: Pick<MemberDTO, 'has_active_qr' | 'qr_revoked_at'>;
}): React.JSX.Element {
  const state = member.has_active_qr
    ? { label: 'QR actif', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' }
    : member.qr_revoked_at
      ? { label: 'QR révoqué', className: 'bg-orange-50 text-orange-700 ring-orange-200' }
      : { label: 'QR absent', className: 'bg-slate-100 text-slate-600 ring-slate-200' };

  return (
    <span className={clsx('rounded-full px-2.5 py-1 text-xs font-medium ring-1', state.className)}>
      {state.label}
    </span>
  );
}

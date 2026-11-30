import { currentUser } from '../../middleware/auth';
import { logAudit } from '../../services/audit.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { accountingDashboardQuerySchema } from './accounting.schemas';
import { getAccountingDashboard, resolveAccountingPeriod } from './accounting.service';
import type { AccountingDashboard } from './accounting.types';

const CASHIER_REASON_LIMIT = 50;

function cashierOnly(roles: string[]): boolean {
  return (
    roles.includes('cashier') && !roles.includes('admin') && !roles.includes('finance_manager')
  );
}

/** Le caissier consulte les annulations mais jamais la note interne complète. */
function restrictForCashier(dashboard: AccountingDashboard): AccountingDashboard {
  return {
    ...dashboard,
    recent_cancellations: dashboard.recent_cancellations.map((cancellation) => ({
      ...cancellation,
      reason:
        cancellation.reason && cancellation.reason.length > CASHIER_REASON_LIMIT
          ? `${cancellation.reason.slice(0, CASHIER_REASON_LIMIT)}…`
          : cancellation.reason,
    })),
  };
}

export const getDashboard = asyncHandler(async (req, res) => {
  const query = accountingDashboardQuerySchema.parse(req.query);
  const resolved = resolveAccountingPeriod(query);
  const dashboard = await getAccountingDashboard(query);
  const user = currentUser(req);

  // Audit unique : uniquement la période demandée, jamais de montant ni de contenu.
  await logAudit({
    actorId: user.id,
    action: 'accounting_dashboard_viewed',
    entityTable: 'accounting',
    entityId: null,
    details: {
      period: resolved.key,
      from_date: resolved.from,
      to_date: resolved.to,
    },
  });

  res.json(cashierOnly(user.roles) ? restrictForCashier(dashboard) : dashboard);
});

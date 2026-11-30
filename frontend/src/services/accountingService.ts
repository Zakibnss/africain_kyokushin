import { api } from './authService';
import type { AccountingDashboard, AccountingDashboardQuery } from '../types/accounting';

function paramsOf(query: AccountingDashboardQuery): Record<string, string> {
  const params: Record<string, string> = {};
  if (query.period) params.period = query.period;
  if (query.from_date) params.from_date = query.from_date;
  if (query.to_date) params.to_date = query.to_date;
  return params;
}

export const accountingService = {
  dashboard(query: AccountingDashboardQuery = {}): Promise<AccountingDashboard> {
    return api
      .get<AccountingDashboard>('/accounting/dashboard', { params: paramsOf(query) })
      .then((response) => response.data);
  },
};

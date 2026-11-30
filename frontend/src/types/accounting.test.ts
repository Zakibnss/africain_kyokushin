import { describe, expect, it } from 'vitest';
import {
  accountingAlertHref,
  formatAccountingTimestamp,
  type AccountingAlert,
} from './accounting';

function alert(type: AccountingAlert['type'], relatedIds?: string[]): AccountingAlert {
  return {
    type,
    severity: 'info',
    message: `Alerte ${type}`,
    ...(relatedIds ? { related_ids: relatedIds } : {}),
  };
}

describe('accounting — drill-down des alertes et horodatages Africa/Algiers', () => {
  it('mappe chaque alerte vers sa page métier', () => {
    expect(accountingAlertHref(alert('many_cancellations_today'))).toBe('/payments?status=cancelled');
    expect(accountingAlertHref(alert('receipt_cancelled_today'))).toBe('/receipts/list?status=cancelled');
    expect(accountingAlertHref(alert('surplus_payment'))).toBe('/payment-status?status=paid');
  });

  it('utilise le premier related_id pour une grosse transaction', () => {
    expect(accountingAlertHref(alert('large_transaction', ['tx-1', 'tx-2']))).toBe(
      '/payments/transactions/tx-1',
    );
    expect(accountingAlertHref(alert('large_transaction'))).toBe('/payments');
  });

  it('formate un timestamp ISO sans dépendre du fuseau de la machine', () => {
    const formatted = formatAccountingTimestamp('2026-11-30T10:30:00.000Z');
    expect(formatted).toMatch(/30\/11\/2026/);
    expect(formatted).toMatch(/11:30/);
  });
});

import { describe, expect, it } from 'vitest';
import {
  formatMoney,
  generateCombinedPdfBuffer,
  generatePdfBuffer,
  type ReceiptPdfContext,
} from '../src/modules/receipts/receipt-pdf.service';

const base: ReceiptPdfContext = {
  receiptNumber: 'REC-2026-0001',
  issuedAt: new Date('2026-06-15T10:30:00.000Z'),
  member: {
    code: 'KYO-001',
    name: 'Amina Benzaid',
    country: 'Algérie',
    role: 'athlete',
  },
  transactionRef: 'PAY-2026-0010',
  mode: 'individual',
  paymentMethod: 'cash',
  cashierName: 'Caissier principal',
  lines: [{ label: 'Kata', amount: 150 }],
  totalAmount: 150,
};

function expectPdf(buffer: Buffer): void {
  expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
  expect(buffer.length).toBeGreaterThan(1000);
}

describe('Reçus PDF — rendu réel sans stockage ni journalisation', () => {
  it('formate les montants DZD avec regroupement par milliers et arrondi unique', () => {
    expect(formatMoney(0)).toBe('0 DZD');
    expect(formatMoney(150)).toBe('150 DZD');
    expect(formatMoney(1500)).toBe('1 500 DZD');
    expect(formatMoney(1234567.895)).toBe('1 234 567,90 DZD');
    expect(formatMoney(40.005)).toBe('40,01 DZD');
    expect(formatMoney(-50)).toBe('-50 DZD');
  });

  it('génère un reçu individuel minimal (sans champs optionnels)', async () => {
    const buffer = await generatePdfBuffer({
      ...base,
      issuedAt: '2026-06-15T10:30:00.000Z',
      member: null,
      paymentMethod: null,
      cashierName: null,
      notes: null,
      lines: [],
      totalAmount: 0,
    });

    expectPdf(buffer);
  });

  it('génère un reçu complet avec restes dus, notes et filigrane « ANNULÉ »', async () => {
    const buffer = await generatePdfBuffer({
      ...base,
      lines: [
        { label: 'Kata', amount: 150, remaining: 50 },
        { label: 'Kumite', amount: 100 },
      ],
      totalRemaining: 50,
      notes: 'Règlement en espèces',
      cancelled: true,
      cancellationReason: 'Erreur de saisie',
    });

    expectPdf(buffer);
  });

  it('génère un reçu collectif avec participants et pagination automatique', async () => {
    const participants = Array.from({ length: 60 }, (_, index) => ({
      code: `KYO-${String(index + 1).padStart(3, '0')}`,
      name: `Membre ${index + 1}`,
      amount: 10,
    }));
    const buffer = await generatePdfBuffer({
      ...base,
      mode: 'collective',
      member: null,
      participants,
      totalAmount: 600,
      lines: [{ label: 'Kata', amount: 600 }],
    });

    expectPdf(buffer);
    expect(buffer.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('génère un PDF combiné avec une page par reçu', async () => {
    const buffer = await generateCombinedPdfBuffer([
      base,
      { ...base, receiptNumber: 'REC-2026-0002', member: null, mode: 'collective' },
    ]);

    expectPdf(buffer);
    expect(buffer.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

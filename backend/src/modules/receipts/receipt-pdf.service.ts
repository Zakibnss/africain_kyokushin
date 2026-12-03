import PDFDocument from 'pdfkit';
import '../../utils/pdf-fonts';
import { algiersDate, algiersTime } from '../../utils/time';

/**
 * Génération des reçus PDF (FR uniquement, devise DZD, police Helvetica).
 * Aucune donnée n'est journalisée ici : le service ne renvoie qu'un Buffer.
 * Les fichiers sont stockés dans le bucket privé `receipts` par receipts.service.
 */

export interface ReceiptPdfLine {
  label: string;
  amount: number;
  remaining?: number;
}

export interface ReceiptPdfParticipant {
  code: string;
  name: string;
  amount: number;
}

export interface ReceiptPdfMember {
  code: string;
  name: string;
  country?: string | null;
  role?: string | null;
}

export interface ReceiptPdfContext {
  receiptNumber: string;
  issuedAt: Date | string;
  member: ReceiptPdfMember | null;
  transactionRef: string;
  mode: 'individual' | 'collective';
  paymentMethod: string | null;
  cashierName: string | null;
  lines: ReceiptPdfLine[];
  totalAmount: number;
  totalRemaining?: number;
  notes?: string | null;
  participants?: ReceiptPdfParticipant[];
  cancelled?: boolean;
  cancellationReason?: string | null;
}

const NAVY = '#1E293B';
const ORANGE = '#EA580C';
const GREY = '#64748B';
const LIGHT = '#E2E8F0';

/** Groupement par milliers avec espace simple (Helvetica n'a pas de NBSP/NNBSP). */
export function formatMoney(amount: number): string {
  const fixed = (Math.round((amount + Number.EPSILON) * 100) / 100).toFixed(2);
  const [integer, decimals] = fixed.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return decimals === '00' ? `${grouped} DZD` : `${grouped},${decimals} DZD`;
}

function issuedLabel(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return `${algiersDate(date)} ${algiersTime(date)} (Africa/Algiers)`;
}

function rule(doc: PDFKit.PDFDocument, y: number, x = 48, width = 499): void {
  doc.moveTo(x, y).lineTo(x + width, y).lineWidth(0.7).strokeColor(LIGHT).stroke();
}

function drawWatermark(doc: PDFKit.PDFDocument): void {
  doc.save();
  doc.rotate(-35, { origin: [297, 420] });
  doc.font('Helvetica-Bold').fontSize(78).fillColor('#DC2626').opacity(0.18);
  doc.text('ANNULÉ', 40, 385, { width: 515, align: 'center' });
  doc.restore();
}

function renderReceipt(doc: PDFKit.PDFDocument, ctx: ReceiptPdfContext, newPage: boolean): void {
  if (newPage) doc.addPage();

  const width = 595;
  doc.rect(0, 0, width, 10).fill(ORANGE);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(15);
  doc.text('KYOKUSHIN EVENT MANAGER', 48, 36, { width: 499, align: 'center' });
  doc.fillColor(GREY).font('Helvetica').fontSize(10);
  doc.text('Compétition Africaine de Kyokushin Kai', 48, 56, { width: 499, align: 'center' });
  doc.font('Helvetica-Oblique').text('Alger, Décembre 2026', 48, 71, { width: 499, align: 'center' });
  rule(doc, 92);

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(19);
  doc.text(`REÇU N° ${ctx.receiptNumber}`, 48, 112, { width: 499, align: 'center' });
  doc.fillColor(GREY).font('Helvetica').fontSize(9);
  doc.text(`Date : ${issuedLabel(ctx.issuedAt)}`, 48, 140, { width: 499, align: 'center' });

  let y = 173;
  doc.fillColor(ORANGE).font('Helvetica-Bold').fontSize(11);
  doc.text(ctx.member ? 'PARTICIPANT' : 'REÇU COLLECTIF GLOBAL', 48, y);
  rule(doc, y + 17);
  y += 28;

  if (ctx.member) {
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(12);
    doc.text(ctx.member.name.toUpperCase(), 48, y, { width: 499 });
    y += 19;
    doc.fillColor(GREY).font('Helvetica').fontSize(9);
    doc.text(
      [
        `ID : ${ctx.member.code}`,
        ctx.member.country ? `Pays : ${ctx.member.country}` : null,
        ctx.member.role ? `Rôle : ${ctx.member.role}` : null,
      ]
        .filter(Boolean)
        .join('   |   '),
      48,
      y,
      { width: 499 },
    );
    y += 24;
  } else {
    doc.fillColor(GREY).font('Helvetica').fontSize(9);
    doc.text('Délégation représentée par le responsable de la transaction collective.', 48, y, { width: 499 });
    y += 24;
  }

  doc.fillColor(ORANGE).font('Helvetica-Bold').fontSize(11);
  doc.text('DÉTAIL', 48, y);
  rule(doc, y + 17);
  y += 28;

  doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8);
  doc.text('TYPE / PRESTATION', 48, y);
  doc.text('MONTANT REÇU', 350, y, { width: 197, align: 'right' });
  y += 15;
  rule(doc, y);

  for (const line of ctx.lines) {
    y += 8;
    doc.fillColor(NAVY).font('Helvetica').fontSize(10);
    doc.text(line.label, 48, y, { width: 290 });
    doc.text(formatMoney(line.amount), 350, y, { width: 197, align: 'right' });
    y += 15;
    if (line.remaining !== undefined && line.remaining > 0) {
      doc.fillColor('#B45309').font('Helvetica-Oblique').fontSize(8);
      doc.text(`Reste dû sur cette prestation : ${formatMoney(line.remaining)}`, 48, y, { width: 499 });
      y += 13;
    }
    rule(doc, y - 2);
  }

  if (ctx.participants && ctx.participants.length > 0) {
    y += 10;
    doc.fillColor(ORANGE).font('Helvetica-Bold').fontSize(10);
    doc.text(`PARTICIPANTS (${ctx.participants.length})`, 48, y);
    y += 16;
    doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8);
    doc.text('ID', 48, y);
    doc.text('NOM', 130, y);
    doc.text('MONTANT ATTRIBUÉ', 350, y, { width: 197, align: 'right' });
    y += 14;
    for (const participant of ctx.participants) {
      doc.fillColor(NAVY).font('Helvetica').fontSize(8);
      doc.text(participant.code, 48, y, { width: 78 });
      doc.text(participant.name, 130, y, { width: 210 });
      doc.text(formatMoney(participant.amount), 350, y, { width: 197, align: 'right' });
      y += 12;
      if (y > 690) {
        doc.addPage();
        y = 48;
      }
    }
  }

  y += 8;
  rule(doc, y, 48, 499);
  y += 14;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(12);
  doc.text(`TOTAL PAYÉ : ${formatMoney(ctx.totalAmount)}`, 48, y, { width: 499, align: 'right' });
  y += 18;
  if (ctx.totalRemaining !== undefined && ctx.totalRemaining > 0) {
    doc.fillColor('#B45309').font('Helvetica-Bold').fontSize(10);
    doc.text(`Reste dû : ${formatMoney(ctx.totalRemaining)}`, 48, y, { width: 499, align: 'right' });
    y += 17;
  }

  y += 6;
  doc.fillColor(GREY).font('Helvetica').fontSize(8);
  doc.text(`Réf. transaction : ${ctx.transactionRef}`, 48, y, { width: 499 });
  y += 12;
  doc.text(`Mode : ${ctx.mode === 'collective' ? 'collectif' : 'individuel'}${ctx.paymentMethod ? `   |   Méthode : ${ctx.paymentMethod}` : ''}`, 48, y, { width: 499 });
  y += 12;
  if (ctx.cashierName) {
    doc.text(`Encaissé par : ${ctx.cashierName}`, 48, y, { width: 499 });
    y += 12;
  }
  if (ctx.notes) {
    doc.text(`Notes : ${ctx.notes}`, 48, y, { width: 499 });
    y += 12;
  }
  if (ctx.cancelled) {
    doc.fillColor('#DC2626').font('Helvetica-Bold').fontSize(9);
    doc.text(`Reçu annulé${ctx.cancellationReason ? ` — motif : ${ctx.cancellationReason}` : ''}`, 48, y, { width: 499 });
    y += 12;
  }

  doc.moveDown(1);
  rule(doc, 760);
  doc.fillColor(GREY).font('Helvetica-Oblique').fontSize(7.5);
  doc.text(
    'Ce reçu est généré électroniquement. Toute reproduction sans annulation préalable est frauduleuse.',
    48,
    768,
    { width: 499, align: 'center' },
  );

  if (ctx.cancelled) drawWatermark(doc);
}

function bufferFromDocument(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

export function generatePdfBuffer(context: ReceiptPdfContext): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  renderReceipt(doc, context, false);
  return bufferFromDocument(doc);
}

/** Un seul PDF multi-pages pour plusieurs reçus (impression combinée). */
export function generateCombinedPdfBuffer(contexts: ReceiptPdfContext[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  contexts.forEach((context, index) => renderReceipt(doc, context, index > 0));
  return bufferFromDocument(doc);
}

import { ZipArchive } from 'archiver';
import { currentUser } from '../../middleware/auth';
import { logAudit } from '../../services/audit.service';
import { badRequest } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';
import { eventStamp } from '../../utils/time';
import * as service from './receipts.service';
import {
  cancelReceiptSchema,
  downloadArchiveSchema,
  generateCollectiveSchema,
  generateIndividualSchema,
  listReceiptsQuerySchema,
  reissueQuerySchema,
} from './receipts.schemas';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function uuidParam(value: unknown, label = 'Reçu'): string {
  const raw = String(Array.isArray(value) ? value[0] ?? '' : value ?? '');
  if (!UUID_PATTERN.test(raw)) throw badRequest('invalid_id', `${label} : UUID invalide.`);
  return raw;
}

function safeFilename(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'receipt';
}

/** Journalise tous les événements renvoyés par le service (IDs uniquement). */
async function logAudits(audits: service.AuditHint[], actorId: string): Promise<void> {
  for (const audit of audits) {
    await logAudit({ ...audit, actorId });
  }
}

export const generate = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = generateIndividualSchema.parse(req.body);
  const result = await service.generateIndividual(input, { id: actor.id, roles: actor.roles });
  await logAudits(result.audits, actor.id);
  res.status(201).json(result.response);
});

export const generateCollective = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = generateCollectiveSchema.parse(req.body);
  const { reissue } = reissueQuerySchema.parse(req.query);
  const result = await service.generateCollective(
    input,
    { id: actor.id, roles: actor.roles },
    reissue === true,
  );
  await logAudits(result.audits, actor.id);
  res.status(201).json(result.response);
});

export const list = asyncHandler(async (req, res) => {
  res.json(await service.listReceipts(listReceiptsQuerySchema.parse(req.query)));
});

export const getById = asyncHandler(async (req, res) => {
  const raw = String(Array.isArray(req.params.id) ? req.params.id[0] ?? '' : req.params.id ?? '');
  if (!UUID_PATTERN.test(raw) && !/^REC-[A-Z0-9]{8,}$/i.test(raw)) {
    throw badRequest('invalid_id', 'Reçu : UUID ou numéro REC-… invalide.');
  }
  res.json(await service.getReceipt(raw));
});

/**
 * PDF d'un reçu.
 * - reçu `issued` : URL signée 1 h (Content-Disposition attachment incluse dans l'URL).
 * - reçu `cancelled` : stream d'un PDF régénéré à la volée avec filigrane ANNULÉ.
 */
export const getPdf = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const result = await service.getPdf(uuidParam(req.params.id));
  if (result.audit) await logAudit({ ...result.audit, actorId: actor.id });
  if (result.url) {
    res.json({ url: result.url, filename: result.filename, expires_in: 3600 });
    return;
  }
  if (!result.buffer) throw badRequest('pdf_unavailable', 'PDF indisponible.');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.send(result.buffer);
});

export const cancel = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const id = uuidParam(req.params.id);
  const input = cancelReceiptSchema.parse(req.body);
  const result = await service.cancelReceipt(id, input, actor.id);
  await logAudit({ ...result.audit, actorId: actor.id });
  res.json({ receipt: result.receipt });
});

/**
 * Téléchargement groupé : un PDF si un seul reçu, sinon une archive ZIP.
 * Le PDF manquant est régénéré côté service (audit receipt_pdf_regenerated).
 */
export const download = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const { receipt_ids } = downloadArchiveSchema.parse(req.body);
  const files = await service.collectPdfs(receipt_ids);
  for (const file of files) {
    if (file.audit) await logAudit({ ...file.audit, actorId: actor.id });
  }

  if (files.length === 1) {
    const file = files[0]!;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename(file.filename)}"`);
    res.send(file.buffer);
    return;
  }

  const filename = `recus-${eventStamp()}.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

  const archive = new ZipArchive({ zlib: { level: 9 } });
  archive.on('error', (err: Error) => {
    console.error('[receipts] Erreur archivage ZIP :', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'archive_error', message: 'Impossible de générer le ZIP.' });
    } else {
      res.destroy(err);
    }
  });
  archive.pipe(res);
  for (const file of files) {
    archive.append(file.buffer, { name: safeFilename(file.filename) });
  }
  await archive.finalize();
});

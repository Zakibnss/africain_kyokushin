import { currentUser } from '../../middleware/auth';
import { logAudit } from '../../services/audit.service';
import { ensureMemberQr, getActiveQrPublicUrl, revokeMemberQr } from '../../services/qr.service';
import { AppError } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';
import {
  analyzeFile,
  buildTemplate,
  createPreviewToken,
  insertMembers,
  verifyPreviewToken,
} from './members.import';
import * as memberService from './members.service';
import {
  createMemberSchema,
  importConfirmBodySchema,
  memberByIdQuerySchema,
  memberListQuerySchema,
  updateMemberSchema,
} from './members.schemas';

function paramId(value: unknown): string {
  return String(Array.isArray(value) ? value[0] ?? '' : value ?? '');
}

function errorCode(error: unknown): string {
  return error instanceof AppError ? error.code : 'qr_generation_error';
}

export const listMembers = asyncHandler(async (req, res) => {
  const query = memberListQuerySchema.parse(req.query);
  res.json(await memberService.listMembers(query));
});

export const getMember = asyncHandler(async (req, res) => {
  const { by } = memberByIdQuerySchema.parse(req.query);
  res.json(await memberService.getMember(paramId(req.params.id), by ?? 'uuid'));
});

export const createMemberRecord = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = createMemberSchema.parse(req.body);
  const member = await memberService.createMember(input);

  await logAudit({
    actorId: actor.id,
    action: 'member_created',
    entityTable: 'members',
    entityId: member.id,
    details: { member_id: member.member_id },
  });

  // Le QR est généré immédiatement, mais un échec Storage ne rollback PAS
  // la création du membre : il restera régénérable depuis sa fiche.
  let qrReady = true;
  let warning: string | undefined;
  try {
    await ensureMemberQr(member.id);
  } catch (error) {
    qrReady = false;
    const code = errorCode(error);
    console.error('[members] QR non généré après création :', code);
    warning = `Membre créé, mais QR indisponible (${code}). Régénérez-le depuis la fiche.`;
  }

  res.status(201).json({
    member: { ...member, has_active_qr: qrReady },
    qr_ready: qrReady,
    ...(warning ? { warning } : {}),
  });
});

export const updateMemberRecord = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = updateMemberSchema.parse(req.body);
  const { member, changes } = await memberService.updateMember(paramId(req.params.id), input);

  await logAudit({
    actorId: actor.id,
    action: 'member_updated',
    entityTable: 'members',
    entityId: member.id,
    details: { changes },
  });

  res.json({ member });
});

export const deleteNotSupported = asyncHandler(async (_req, res) => {
  res.status(405).json({
    error: 'delete_not_supported',
    message: 'Un membre ne se supprime pas (références financières et logistiques).',
    alternative: 'POST /api/members/:id/revoke-qr',
  });
});

export const revokeMemberQrCode = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  await revokeMemberQr(paramId(req.params.id), actor.id);
  res.json({ revoked: true });
});

/** URL publique contrôlée : admin/member_manager uniquement (voir routes). */
export const getPublicUrl = asyncHandler(async (req, res) => {
  const url = await getActiveQrPublicUrl(paramId(req.params.id));
  res.json({ public_url: url });
});

export const getCountries = asyncHandler(async (_req, res) => {
  res.json({ data: await memberService.listCountries() });
});

export const importPreview = asyncHandler(async (req, res) => {
  const analyzed = await analyzeFile(req.file);
  res.json({
    ...analyzed.preview,
    preview_token: createPreviewToken(analyzed.fileHash),
  });
});

export const importConfirm = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const { preview_token } = importConfirmBodySchema.parse(req.body);
  const analyzed = await analyzeFile(req.file);
  verifyPreviewToken(preview_token, analyzed.fileHash);

  const inserted = await insertMembers(analyzed.insertRows);
  const qrFailed: Array<{ member_id: string; error: string }> = [];
  let qrReady = 0;

  for (const item of inserted) {
    try {
      await ensureMemberQr(item.id);
      qrReady += 1;
    } catch (error) {
      qrFailed.push({ member_id: item.member_id, error: errorCode(error) });
    }
  }

  await logAudit({
    actorId: actor.id,
    action: 'members_imported',
    entityTable: 'members',
    entityId: null,
    details: {
      imported: inserted.length,
      skipped_errors: analyzed.preview.errors.length,
      skipped_duplicates:
        analyzed.preview.duplicates_in_file.length + analyzed.preview.duplicates_in_db.length,
      qr_failed_count: qrFailed.length,
    },
  });

  res.json({
    imported: inserted.length,
    skipped_errors: analyzed.preview.errors.length,
    skipped_duplicates:
      analyzed.preview.duplicates_in_file.length + analyzed.preview.duplicates_in_db.length,
    qr_ready: qrReady,
    qr_failed: qrFailed,
    inserted_ids: inserted.map((item) => item.id),
  });
});

export const downloadTemplate = asyncHandler(async (_req, res) => {
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', 'attachment; filename="modele-import-membres.xlsx"');
  res.send(buildTemplate());
});

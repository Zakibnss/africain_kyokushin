import { Router } from 'express';
import { ZipArchive } from 'archiver';
import { z } from 'zod';
import { MEMBER_ROLES } from '../../domain/roles';
import { authenticate, currentUser } from '../../middleware/auth';
import { requireRole } from '../../middleware/requireRole';
import { logAudit } from '../../services/audit.service';
import { ensureMemberQr, revokeMemberQr, unrevokeMemberQr } from '../../services/qr.service';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError, badRequest } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';
import { eventStamp } from '../../utils/time';

export const qrRouter = Router();

qrRouter.use(authenticate, requireRole('admin', 'member_manager'));

const noDuplicateIds = <T extends { member_ids: string[] }>(value: T): boolean =>
  new Set(value.member_ids).size === value.member_ids.length;

const duplicateIdsIssue = {
  message: 'Un member_id UUID ne doit pas être dupliqué.',
  path: ['member_ids'] as [string],
};

const memberIdsSchema = z
  .object({ member_ids: z.array(z.uuid()).min(1).max(500) })
  .refine(noDuplicateIds, duplicateIdsIssue);

/** `unrevoke` est un opt-in explicite : réactive un QR révoqué lors de la génération. */
const generateSchema = z
  .object({
    member_ids: z.array(z.uuid()).min(1).max(500),
    unrevoke: z.boolean().optional(),
  })
  .refine(noDuplicateIds, duplicateIdsIssue);

const listQuerySchema = z.object({
  country_id: z.coerce.number().int().optional(),
  role: z.enum(MEMBER_ROLES).optional(),
  search: z.string().trim().optional(),
});

/** Nom de fichier sûr pour l'en-tête Content-Disposition. */
function safeFilename(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'member';
}

async function validateMemberIds(ids: string[]): Promise<Map<string, string>> {
  const { data, error } = await supabaseAdmin
    .from('members')
    .select('id, member_id')
    .in('id', ids);

  if (error) {
    throw new AppError(500, 'database_error', 'Impossible de vérifier les membres.');
  }

  const found = new Map((data ?? []).map((row) => [row.id, row.member_id as string]));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw badRequest('member_not_found', 'Certains membres sont introuvables.', {
      missing_ids: missing,
    });
  }
  return found;
}

qrRouter.post(
  '/generate',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const { member_ids, unrevoke } = generateSchema.parse(req.body);
    const memberLabels = await validateMemberIds(member_ids);

    await logAudit({
      actorId: actor.id,
      action: 'qr_batch_generated',
      entityTable: 'members',
      details: { count: member_ids.length, member_ids: [...memberLabels.values()] },
    });

    if (member_ids.length === 1) {
      const id = member_ids[0]!;
      const png = await ensureMemberQr(id, { unrevoke });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeFilename(memberLabels.get(id) ?? id)}.png"`,
      );
      res.send(png);
      return;
    }

    // N > 1 : archive streamée, un seul PNG en mémoire à la fois.
    const filename = `qr-codes-${eventStamp()}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on('error', (err: Error) => {
      console.error('[qr] Erreur archivage ZIP :', err.message);
      if (!res.headersSent) {
        res.status(500).json({ error: 'archive_error', message: 'Impossible de générer le ZIP.' });
      } else {
        res.destroy(err);
      }
    });
    archive.pipe(res);

    try {
      for (const id of member_ids) {
        const png = await ensureMemberQr(id, { unrevoke });
        archive.append(png, { name: `${safeFilename(memberLabels.get(id) ?? id)}.png` });
      }
      await archive.finalize();
    } catch (err) {
      // Les en-têtes sont déjà envoyés : on ne peut pas répondre en JSON.
      console.error('[qr] Échec pendant la génération du ZIP :', err instanceof Error ? err.message : 'erreur inconnue');
      archive.abort();
      res.destroy(err instanceof Error ? err : new Error('Erreur de génération du ZIP.'));
    }
  }),
);

qrRouter.post(
  '/revoke',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const { member_ids } = memberIdsSchema.parse(req.body);
    const memberLabels = await validateMemberIds(member_ids);

    for (const id of member_ids) {
      await revokeMemberQr(id, actor.id);
    }

    await logAudit({
      actorId: actor.id,
      action: 'qr_batch_revoked',
      entityTable: 'members',
      details: { count: member_ids.length, member_ids: [...memberLabels.values()] },
    });

    res.json({ revoked: member_ids.length });
  }),
);

qrRouter.post(
  '/reactivate',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const { member_ids } = memberIdsSchema.parse(req.body);
    const memberLabels = await validateMemberIds(member_ids);

    for (const id of member_ids) {
      await unrevokeMemberQr(id);
    }

    await logAudit({
      actorId: actor.id,
      action: 'qr_reactivated',
      entityTable: 'members',
      details: { member_ids: [...memberLabels.values()] },
    });

    res.json({ reactivated: member_ids.length });
  }),
);

qrRouter.get(
  '/members',
  asyncHandler(async (req, res) => {
    const query = listQuerySchema.parse(req.query);

    let membersQuery = supabaseAdmin
      .from('members')
      .select(
        'id, member_id, first_name, last_name, role, country_id, qr_token_hash, qr_token_revoked_at',
      );

    if (query.country_id !== undefined) {
      membersQuery = membersQuery.eq('country_id', query.country_id);
    }
    if (query.role !== undefined) {
      membersQuery = membersQuery.eq('role', query.role);
    }

    const { data: members, error: membersError } = await membersQuery.order('last_name').limit(2000);
    if (membersError) {
      throw new AppError(500, 'database_error', 'Impossible de lister les membres.');
    }

    const { data: countries, error: countriesError } = await supabaseAdmin
      .from('countries')
      .select('id, name, iso2')
      .order('name')
      .limit(300);

    if (countriesError) {
      throw new AppError(500, 'database_error', 'Impossible de charger les pays.');
    }
    const countryMap = new Map(
      (countries ?? []).map((country) => [
        country.id,
        { name: country.name as string, iso2: (country.iso2 as string).trim() },
      ]),
    );

    const search = query.search?.toLowerCase();
    const list = (members ?? [])
      .filter((row) => {
        if (!search) return true;
        return (
          row.member_id.toLowerCase().includes(search) ||
          row.first_name.toLowerCase().includes(search) ||
          row.last_name.toLowerCase().includes(search)
        );
      })
      .map((row) => ({
        id: row.id,
        member_id: row.member_id,
        first_name: row.first_name,
        last_name: row.last_name,
        country: countryMap.get(row.country_id as number) ?? null,
        role: row.role,
        // `qr_token_hash` est déprécié : la révocation est l'unique source de vérité.
        has_active_qr: row.qr_token_revoked_at === null,
        qr_revoked_at: row.qr_token_revoked_at,
      }));

    // Aucun token ni hash n'est sérialisé dans la réponse.
    res.json({
      members: list,
      total: list.length,
      countries: (countries ?? []).map((country) => ({
        id: country.id as number,
        name: country.name as string,
        iso2: (country.iso2 as string).trim(),
      })),
    });
  }),
);

// Toute route /api/qr/* inconnue reste protégée par les mêmes rôles.
qrRouter.use((_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route QR inconnue.' });
});

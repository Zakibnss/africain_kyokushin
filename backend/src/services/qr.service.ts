import QRCode from 'qrcode';
import { env } from '../config/env';
import { AppError, conflict, notFound } from '../types/errors';
import { logAudit } from './audit.service';
import { supabaseAdmin } from './supabaseAdmin';

export const QR_BUCKET = 'qr-codes';

/**
 * URL encodée dans le QR code. Le registration_id n'est PAS un secret :
 * l'URL est déterministe et peut être reconstruite à tout moment.
 */
export function buildScanUrl(registrationId: string): string {
  return `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/scan/${encodeURIComponent(registrationId)}`;
}

/** PNG 600px, marge 2, correction d'erreur H — octets identiques pour un même ID. */
export async function generateQrPngBuffer(registrationId: string): Promise<Buffer> {
  return QRCode.toBuffer(buildScanUrl(registrationId), {
    type: 'png',
    width: 600,
    margin: 2,
    errorCorrectionLevel: 'H',
  });
}

/** Le bucket est indexé par registration_id, pas par l'UUID interne. */
function storagePath(registrationId: string): string {
  return `${registrationId}.png`;
}

interface MemberQrRow {
  id: string;
  member_id: string;
  qr_token_revoked_at: string | null;
}

async function loadMember(memberId: string): Promise<MemberQrRow> {
  const { data, error } = await supabaseAdmin
    .from('members')
    .select('id, member_id, qr_token_revoked_at')
    .eq('id', memberId)
    .maybeSingle();

  if (error) {
    throw new AppError(500, 'database_error', 'Impossible de charger le membre.');
  }
  if (!data) {
    throw notFound('member_not_found', 'Membre introuvable.');
  }
  return data as MemberQrRow;
}

export interface EnsureMemberQrOptions {
  /** Réactivation explicite (admin) : autorise la génération sur un QR révoqué. */
  unrevoke?: boolean;
}

/**
 * Génère le PNG déterministe du membre et l'uploade dans le bucket privé.
 *
 * `qr_token_revoked_at` est la seule source de vérité :
 * - NULL      → QR actif, régénération identique autorisée (upsert) ;
 * - NOT NULL  → QR révoqué, 409 `qr_revoked` sauf opt-in `unrevoke`.
 *
 * La colonne `qr_token_hash` est dépréciée : aucun secret n'est plus créé
 * ni stocké (voir migration 006_deprecate_qr_token_hash.sql).
 */
export async function ensureMemberQr(
  memberId: string,
  options: EnsureMemberQrOptions = {},
): Promise<Buffer> {
  const member = await loadMember(memberId);

  if (member.qr_token_revoked_at && !options.unrevoke) {
    throw conflict('qr_revoked', 'QR révoqué : réactivez-le avant de le régénérer.');
  }

  const png = await generateQrPngBuffer(member.member_id);

  const { error: uploadError } = await supabaseAdmin.storage
    .from(QR_BUCKET)
    .upload(storagePath(member.member_id), png, {
      contentType: 'image/png',
      upsert: true,
    });

  if (uploadError) {
    throw new AppError(500, 'storage_error', 'Impossible de stocker le PNG du QR code.');
  }

  if (member.qr_token_revoked_at && options.unrevoke) {
    const { error: updateError } = await supabaseAdmin
      .from('members')
      .update({ qr_token_revoked_at: null })
      .eq('id', memberId);

    if (updateError) {
      throw new AppError(500, 'database_error', 'Impossible de réactiver le QR du membre.');
    }
  }

  return png;
}

export interface MemberQrPublicUrl {
  public_url: string;
  active: boolean;
}

/**
 * URL publique contrôlée (admin/member_manager uniquement côté route).
 * Aucun secret à masquer, mais l'état de révocation est renvoyé pour que
 * l'UI n'ouvre pas une fiche qui répondra 404.
 */
export async function getMemberQrPublicUrl(memberId: string): Promise<MemberQrPublicUrl> {
  const member = await loadMember(memberId);
  return {
    public_url: buildScanUrl(member.member_id),
    active: member.qr_token_revoked_at === null,
  };
}

/** Révoque le QR d'un membre : le scan public répond 404, quelle que soit l'IP. */
export async function revokeMemberQr(memberId: string, actorId?: string): Promise<void> {
  const member = await loadMember(memberId);
  const { data, error } = await supabaseAdmin
    .from('members')
    .update({ qr_token_revoked_at: new Date().toISOString() })
    .eq('id', memberId)
    .select('id')
    .maybeSingle();

  if (error) {
    throw new AppError(500, 'database_error', 'Impossible de révoquer le QR code.');
  }
  if (!data) {
    throw notFound('member_not_found', 'Membre introuvable.');
  }

  const { error: removeError } = await supabaseAdmin.storage
    .from(QR_BUCKET)
    .remove([storagePath(member.member_id)]);

  if (removeError) {
    console.error('[qr] Suppression du PNG obsolète impossible :', removeError.message);
  }

  await logAudit({
    actorId: actorId ?? null,
    action: 'qr_revoked',
    entityTable: 'members',
    entityId: memberId,
    details: { member_id: memberId },
  });
}

/**
 * Réactive un QR révoqué : remet `qr_token_revoked_at` à NULL et régénère le
 * PNG (l'URL étant déterministe, le fichier est identique à l'original).
 * L'audit de lot est écrit par la route `/api/qr/reactivate`.
 */
export async function unrevokeMemberQr(memberId: string): Promise<void> {
  await ensureMemberQr(memberId, { unrevoke: true });
}

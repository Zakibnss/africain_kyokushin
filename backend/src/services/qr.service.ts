import { createHash, randomBytes } from 'node:crypto';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import QRCode from 'qrcode';
import { env } from '../config/env';
import { AppError, conflict, notFound } from '../types/errors';
import { logAudit } from './audit.service';
import { supabaseAdmin } from './supabaseAdmin';

export const QR_BUCKET = 'qr-codes';

export interface QrTokenMaterial {
  token: string;
  hash: string;
}

/** Token opaque 256 bits + son empreinte SHA-256 hexadecimal. */
export function generateQrToken(): QrTokenMaterial {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

/** SHA-256 hex, utilisé pour la vérification publique. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** URL publique encodée dans le QR code. */
export function buildScanUrl(token: string): string {
  return `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/participant/scan/${token}`;
}

/** PNG 600px, marge 2, correction d'erreur H. */
export async function generateQrPngBuffer(url: string): Promise<Buffer> {
  return QRCode.toBuffer(url, {
    type: 'png',
    width: 600,
    margin: 2,
    errorCorrectionLevel: 'H',
  });
}

function storagePath(memberId: string): string {
  return `${memberId}.png`;
}

interface MemberQrRow {
  id: string;
  member_id: string;
  qr_token_hash: string | null;
  qr_token_revoked_at: string | null;
}

async function loadMember(memberId: string): Promise<MemberQrRow> {
  const { data, error } = await supabaseAdmin
    .from('members')
    .select('id, member_id, qr_token_hash, qr_token_revoked_at')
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

/**
 * Garantit l'existence d'un QR actif pour un membre et renvoie son PNG.
 *
 * RÈGLE CRITIQUE : le token en clair n'est jamais persisté. Si un QR actif
 * existe déjà, on réutilise le PNG stocké dans Supabase Storage plutôt que
 * de régénérer un token (ce qui invaliderait la carte physique déjà émise).
 */
export async function ensureMemberQr(memberId: string): Promise<Buffer> {
  const member = await loadMember(memberId);

  if (member.qr_token_hash && !member.qr_token_revoked_at) {
    const { data: existing, error: downloadError } = await supabaseAdmin.storage
      .from(QR_BUCKET)
      .download(storagePath(memberId));

    if (!downloadError && existing) {
      return Buffer.from(await existing.arrayBuffer());
    }

    // Le hash est actif : régénérer produirait un token différent et rendrait
    // l'ancienne carte invalide. On demande une révocation explicite.
    throw conflict(
      'qr_png_missing',
      'QR actif mais fichier introuvable : révoquez le QR avant de le régénérer.',
    );
  }

  const { token, hash } = generateQrToken();
  const png = await generateQrPngBuffer(buildScanUrl(token));

  const { error: updateError } = await supabaseAdmin
    .from('members')
    .update({ qr_token_hash: hash, qr_token_revoked_at: null })
    .eq('id', memberId);

  if (updateError) {
    throw new AppError(500, 'database_error', 'Impossible d\'enregistrer le QR du membre.');
  }

  const { error: uploadError } = await supabaseAdmin.storage
    .from(QR_BUCKET)
    .upload(storagePath(memberId), png, {
      contentType: 'image/png',
      upsert: true,
    });

  if (uploadError) {
    // Rollback : on restaure l'état précédent pour autoriser une nouvelle
    // tentative (aucun token en clair n'est conservé).
    await supabaseAdmin
      .from('members')
      .update({
        qr_token_hash: member.qr_token_hash ?? null,
        qr_token_revoked_at: member.qr_token_revoked_at ?? null,
      })
      .eq('id', memberId);
    throw new AppError(500, 'storage_error', 'Impossible de stocker le PNG du QR code.');
  }

  return png;
}

/**
 * URL publique d'un QR actif, pour un usage admin contrôlé uniquement.
 *
 * Le token n'étant jamais persisté en clair, on le relit depuis le PNG stocké
 * dans le bucket privé, puis on vérifie que son hash correspond au hash actif.
 * Seule l'URL complète est renvoyée (elle contient intrinsèquement le token),
 * jamais le token comme champ séparé, jamais de journalisation.
 */
export async function getActiveQrPublicUrl(memberId: string): Promise<string> {
  const member = await loadMember(memberId);
  if (!member.qr_token_hash || member.qr_token_revoked_at) {
    throw notFound('no_active_qr', 'Aucun QR actif pour ce membre.');
  }

  const { data, error } = await supabaseAdmin.storage
    .from(QR_BUCKET)
    .download(storagePath(memberId));

  if (error || !data) {
    throw conflict('qr_png_missing', 'PNG du QR introuvable dans le stockage.');
  }

  let png: PNG;
  try {
    png = PNG.sync.read(Buffer.from(await data.arrayBuffer()));
  } catch {
    throw new AppError(500, 'qr_decode_failed', 'PNG du QR illisible.');
  }

  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  if (!decoded?.data) {
    throw new AppError(500, 'qr_decode_failed', 'Impossible de relire le QR depuis le PNG.');
  }

  const token = tokenFromScanUrl(decoded.data);
  if (!token || hashToken(token) !== member.qr_token_hash) {
    throw conflict('qr_png_mismatch', 'Le QR stocké ne correspond pas au hash actif.');
  }

  return decoded.data;
}

/** Extrait le token d'une URL de scan, en refusant toute origine étrangère. */
function tokenFromScanUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.origin !== new URL(env.PUBLIC_BASE_URL).origin) return null;
    const match = /^\/participant\/scan\/([^/]+)$/.exec(parsed.pathname);
    return match ? decodeURIComponent(match[1]!) : null;
  } catch {
    return null;
  }
}

/** Révoque le QR d'un membre : plus aucun scan possible avec l'ancien token. */
export async function revokeMemberQr(memberId: string, actorId?: string): Promise<void> {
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
    .remove([storagePath(memberId)]);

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

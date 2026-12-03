/**
 * Extraction du registration_id depuis le contenu d'un QR code.
 *
 * Le QR officiel encode une URL déterministe :
 *   {PUBLIC_BASE_URL}/scan/{registration_id}
 *
 * Le scanner ne doit jamais transmettre l'URL complète au backend : il
 * extrait uniquement l'identifiant fonctionnel (ex. « KYK-001 »), qui sera
 * ensuite envoyé comme `member_code` aux endpoints existants.
 */

export type QrExtraction =
  | { ok: true; id: string }
  | { ok: false; error: 'empty' | 'invalid' };

const SCAN_SEGMENT = '/scan/';
const MAX_ID_LENGTH = 100;

function normalizeId(value: string): QrExtraction {
  const id = value.trim();
  if (!id) return { ok: false, error: 'empty' };
  if (id.length > MAX_ID_LENGTH) return { ok: false, error: 'invalid' };
  // Un identifiant ne doit pas contenir de séparateur de chemin, de query,
  // de fragment ni de caractère de contrôle.
  if (/[/\\?#\u0000-\u001f]/.test(id)) return { ok: false, error: 'invalid' };
  return { ok: true, id };
}

/**
 * Accepte :
 * - une URL absolue (`https://…/scan/KYK-001`) ;
 * - un chemin local (`/scan/KYK-001`) ;
 * - une URL sans schéma (`exemple.test/scan/KYK-001`) ;
 * - un identifiant seul (`KYK-001`, QR mal formé mais exploitable).
 */
export function extractRegistrationId(raw: string): QrExtraction {
  const text = raw.trim();
  if (!text) return { ok: false, error: 'empty' };

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  const looksLikePath = text.startsWith('/') || text.includes(SCAN_SEGMENT);

  if (hasScheme || looksLikePath) {
    let candidate = text;
    if (!hasScheme) {
      candidate = text.startsWith('/') ? `https://qr.local${text}` : `https://qr.local/${text}`;
    }

    try {
      const url = new URL(candidate);
      const match = /\/scan\/([^/?#]+)/.exec(url.pathname);
      if (!match?.[1]) return { ok: false, error: 'invalid' };

      let decoded: string;
      try {
        decoded = decodeURIComponent(match[1]);
      } catch {
        return { ok: false, error: 'invalid' };
      }
      return normalizeId(decoded);
    } catch {
      return { ok: false, error: 'invalid' };
    }
  }

  // QR mal formé : on accepte l'identifiant brut (ex. « KYK-001 »).
  return normalizeId(text);
}

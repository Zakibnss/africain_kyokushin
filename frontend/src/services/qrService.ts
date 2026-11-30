import { api } from './authService';
import type { QrMembersQuery, QrMembersResponse } from '../types/qr';

function filenameFromDisposition(disposition: string | undefined, fallback: string): string {
  if (!disposition) return fallback;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1].replace(/^"|"$/g, ''));
    } catch {
      /* disposition invalide : on utilise le fallback */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  return plain?.[1]?.trim() || fallback;
}

function fallbackFilename(memberIds: string[]): string {
  if (memberIds.length === 1) return `${memberIds[0]}.png`;
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `qr-codes-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.zip`;
}

/** Télécharge le PNG (1 membre) ou le ZIP (N membres) renvoyé par l'API. */
export async function downloadQrCodes(
  memberIds: string[],
  options: { unrevoke?: boolean } = {},
): Promise<void> {
  const response = await api.post(
    '/qr/generate',
    { member_ids: memberIds, ...(options.unrevoke ? { unrevoke: true } : {}) },
    { responseType: 'blob' },
  );
  const filename = filenameFromDisposition(
    response.headers['content-disposition'] as string | undefined,
    fallbackFilename(memberIds),
  );

  const blob = new Blob([response.data as BlobPart]);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export const qrService = {
  listMembers(query: QrMembersQuery): Promise<QrMembersResponse> {
    return api.get<QrMembersResponse>('/qr/members', { params: query }).then((res) => res.data);
  },

  async revoke(memberIds: string[]): Promise<number> {
    const { data } = await api.post<{ revoked: number }>('/qr/revoke', {
      member_ids: memberIds,
    });
    return data.revoked;
  },

  async reactivate(memberIds: string[]): Promise<number> {
    const { data } = await api.post<{ reactivated: number }>('/qr/reactivate', {
      member_ids: memberIds,
    });
    return data.reactivated;
  },

  downloadQrCodes,
};

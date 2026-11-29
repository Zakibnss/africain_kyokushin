import { api } from './authService';
import type {
  CancelReceiptResponse,
  GenerateCollectiveResponse,
  GenerateReceiptResponse,
  ReceiptDTO,
  ReceiptListParams,
  ReceiptListResponse,
  ReceiptPdfResponse,
  ReceiptScope,
} from '../types/receipt';
import type { PaymentCode } from '../types/participant';

function paramsOf(values: object): Record<string, string | number | undefined> {
  const result: Record<string, string | number | undefined> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === '') continue;
    result[key] = String(value);
  }
  return result;
}

function filenameFromDisposition(disposition: string | undefined, fallback: string): string {
  if (!disposition) return fallback;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1].replace(/^"|"$/g, ''));
    } catch {
      /* disposition invalide : on garde le fallback */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  return plain?.[1]?.trim() || fallback;
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export interface GenerateReceiptRequest {
  member_id?: string;
  member_code?: string;
  payment_type_codes: PaymentCode[];
  transaction_ids?: string[];
  notes?: string;
}

export interface GenerateCollectiveRequest {
  transaction_id: string;
  scope: ReceiptScope;
  notes?: string;
}

export interface PdfResult {
  url?: string;
  blob?: Blob;
  filename: string;
}

export const receiptService = {
  generate(body: GenerateReceiptRequest): Promise<GenerateReceiptResponse> {
    return api.post<GenerateReceiptResponse>('/receipts/generate', body).then((res) => res.data);
  },

  generateCollective(
    body: GenerateCollectiveRequest,
    reissue = false,
  ): Promise<GenerateCollectiveResponse> {
    return api
      .post<GenerateCollectiveResponse>('/receipts/generate-collective', body, {
        params: reissue ? { reissue: true } : undefined,
      })
      .then((res) => res.data);
  },

  list(params: ReceiptListParams = {}): Promise<ReceiptListResponse> {
    return api
      .get<ReceiptListResponse>('/receipts', { params: paramsOf(params) })
      .then((res) => res.data);
  },

  get(id: string): Promise<ReceiptDTO> {
    return api.get<ReceiptDTO>(`/receipts/${encodeURIComponent(id)}`).then((res) => res.data);
  },

  /**
   * `issued` ⇒ URL signée 1 h ; `cancelled` ⇒ PDF streamé avec filigrane.
   * La réponse est lue en blob pour gérer les deux formes sans ambiguïté.
   */
  async pdf(id: string): Promise<PdfResult> {
    const response = await api.get<Blob>(`/receipts/${encodeURIComponent(id)}/pdf`, {
      responseType: 'blob',
    });
    const contentType = String(response.headers['content-type'] ?? '');
    if (contentType.includes('application/json')) {
      const parsed = JSON.parse(await response.data.text()) as ReceiptPdfResponse;
      return { url: parsed.url, filename: parsed.filename ?? `${id}.pdf` };
    }
    return {
      blob: response.data,
      filename: filenameFromDisposition(
        response.headers['content-disposition'] as string | undefined,
        `${id}.pdf`,
      ),
    };
  },

  async downloadPdf(id: string): Promise<void> {
    const result = await this.pdf(id);
    if (result.url) {
      window.open(result.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (result.blob) saveBlob(result.blob, result.filename);
  },

  cancel(id: string, reason: string): Promise<CancelReceiptResponse> {
    return api
      .post<CancelReceiptResponse>(`/receipts/${encodeURIComponent(id)}/cancel`, { reason })
      .then((res) => res.data);
  },

  /** PDF unique ou ZIP, selon le nombre d'IDs. */
  async downloadArchive(ids: string[]): Promise<void> {
    const response = await api.post('/receipts/download', { receipt_ids: ids }, { responseType: 'blob' });
    const blob = new Blob([response.data as BlobPart]);
    const isZip = String(response.headers['content-type'] ?? '').includes('application/zip');
    const filename = filenameFromDisposition(
      response.headers['content-disposition'] as string | undefined,
      isZip ? 'recus.zip' : 'recu.pdf',
    );
    saveBlob(blob, filename);
  },
};

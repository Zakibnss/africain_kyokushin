import { api } from './authService';
import type {
  CreateMemberRequest,
  CreateMemberResponse,
  ImportConfirmResponse,
  ImportPreviewResponse,
  MemberCountriesResponse,
  MemberDetailResponse,
  MemberListParams,
  MemberListResponse,
  PublicUrlResponse,
  UpdateMemberRequest,
  UpdateMemberResponse,
} from '../types/member';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export const memberService = {
  list(params: MemberListParams = {}): Promise<MemberListResponse> {
    const query: Record<string, string | number | undefined> = {
      country_id: params.country_id,
      role: params.role,
      search: params.search,
      page: params.page,
      page_size: params.page_size,
      // Format attendu par le backend : ?ids=uuid1,uuid2
      ids: params.ids && params.ids.length > 0 ? params.ids.join(',') : undefined,
      unassigned: params.unassigned ? 'true' : undefined,
    };
    return api.get<MemberListResponse>('/members', { params: query }).then((res) => res.data);
  },

  countries(): Promise<MemberCountriesResponse> {
    return api.get<MemberCountriesResponse>('/countries').then((res) => res.data);
  },

  getById(id: string, by?: 'member_id'): Promise<MemberDetailResponse> {
    return api
      .get<MemberDetailResponse>(`/members/${encodeURIComponent(id)}`, {
        params: by ? { by } : undefined,
      })
      .then((res) => res.data);
  },

  create(body: CreateMemberRequest): Promise<CreateMemberResponse> {
    return api.post<CreateMemberResponse>('/members', body).then((res) => res.data);
  },

  update(id: string, body: UpdateMemberRequest): Promise<UpdateMemberResponse> {
    return api.put<UpdateMemberResponse>(`/members/${encodeURIComponent(id)}`, body).then((res) => res.data);
  },

  async revokeQr(id: string): Promise<void> {
    await api.post(`/members/${encodeURIComponent(id)}/revoke-qr`);
  },

  async getPublicUrl(id: string): Promise<string> {
    const { data } = await api.get<PublicUrlResponse>(
      `/members/${encodeURIComponent(id)}/public-url`,
    );
    return data.public_url;
  },

  importPreview(file: File): Promise<ImportPreviewResponse> {
    const form = new FormData();
    form.append('file', file);
    return api.post<ImportPreviewResponse>('/members/import/preview', form).then((res) => res.data);
  },

  importConfirm(file: File, previewToken: string): Promise<ImportConfirmResponse> {
    const form = new FormData();
    form.append('file', file);
    form.append('preview_token', previewToken);
    return api.post<ImportConfirmResponse>('/members/import/confirm', form).then((res) => res.data);
  },

  async downloadTemplate(): Promise<void> {
    const response = await api.get<Blob>('/members/import/template', { responseType: 'blob' });
    const disposition = response.headers['content-disposition'] as string | undefined;
    const match = /filename="?([^";]+)"?/i.exec(disposition ?? '');
    downloadBlob(new Blob([response.data as BlobPart]), match?.[1] ?? 'modele-import-membres.xlsx');
  },
};

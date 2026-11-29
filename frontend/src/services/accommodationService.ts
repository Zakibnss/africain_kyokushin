import { api } from './authService';
import type {
  AssignRequest,
  AssignResponse,
  BlockDTO,
  MemberAccommodationDTO,
  OccupancyDTO,
  RoomDTO,
  RoomDetailDTO,
  RoomLookupParams,
} from '../types/accommodation';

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

export const accommodationService = {
  blocks(): Promise<BlockDTO[]> {
    return api.get<{ data: BlockDTO[] }>('/accommodation/blocks').then((res) => res.data.data);
  },

  createBlock(body: { name: string; description?: string }): Promise<BlockDTO> {
    return api.post<{ block: BlockDTO }>('/accommodation/blocks', body).then((res) => res.data.block);
  },

  updateBlock(id: number, body: { name?: string; description?: string }): Promise<BlockDTO> {
    return api
      .put<{ block: BlockDTO }>(`/accommodation/blocks/${id}`, body)
      .then((res) => res.data.block);
  },

  deleteBlock(id: number): Promise<void> {
    return api.delete(`/accommodation/blocks/${id}`).then(() => undefined);
  },

  rooms(params: {
    block_id?: number;
    search?: string;
    has_free_beds?: boolean;
    include?: 'residents';
  } = {}): Promise<RoomDTO[]> {
    return api
      .get<{ data: RoomDTO[] }>('/accommodation/rooms', { params })
      .then((res) => res.data.data);
  },

  createRoom(body: { block_id: number; room_number: string; capacity: number }): Promise<RoomDTO> {
    return api.post<{ room: RoomDTO }>('/accommodation/rooms', body).then((res) => res.data.room);
  },

  updateRoom(id: number, body: { room_number?: string; capacity?: number }): Promise<RoomDTO> {
    return api
      .put<{ room: RoomDTO }>(`/accommodation/rooms/${id}`, body)
      .then((res) => res.data.room);
  },

  deleteRoom(id: number): Promise<void> {
    return api.delete(`/accommodation/rooms/${id}`).then(() => undefined);
  },

  assign(body: AssignRequest): Promise<AssignResponse> {
    return api.post<AssignResponse>('/accommodation/assign', body).then((res) => res.data);
  },

  cancelAssignment(id: string, reason?: string): Promise<void> {
    return api.post(`/accommodation/assignments/${encodeURIComponent(id)}/cancel`, { reason }).then(() => undefined);
  },

  member(id: string, by?: 'member_id'): Promise<MemberAccommodationDTO> {
    return api
      .get<MemberAccommodationDTO>(`/accommodation/member/${encodeURIComponent(id)}`, {
        params: by ? { by } : undefined,
      })
      .then((res) => res.data);
  },

  room(params: RoomLookupParams): Promise<RoomDetailDTO> {
    return api
      .get<RoomDetailDTO>('/accommodation/room', { params })
      .then((res) => res.data);
  },

  occupancy(blockId?: number): Promise<OccupancyDTO> {
    return api
      .get<OccupancyDTO>('/accommodation/occupancy', {
        params: blockId === undefined ? undefined : { block_id: blockId },
      })
      .then((res) => res.data);
  },

  async downloadRooms(blockId?: number): Promise<void> {
    const response = await api.get<Blob>('/accommodation/export/rooms', {
      params: blockId === undefined ? undefined : { block_id: blockId },
      responseType: 'blob',
    });
    const disposition = response.headers['content-disposition'] as string | undefined;
    const match = /filename="?([^";]+)"?/i.exec(disposition ?? '');
    downloadBlob(
      new Blob([response.data as BlobPart]),
      match?.[1] ?? 'etat-hebergement.xlsx',
    );
  },
};

import type { MemberRole } from './participant';

export interface CountryDTO {
  id: number;
  name: string;
  iso2: string;
}

export interface BlockRefDTO {
  id: number;
  name: string;
}

export interface BlockDTO extends BlockRefDTO {
  description: string | null;
  rooms_count: number;
  total_capacity: number;
  occupied_beds: number;
  free_beds: number;
  created_at: string;
}

export interface ResidentDTO {
  assignment_id: string;
  member_uuid: string;
  member_id: string;
  first_name: string;
  last_name: string;
  assigned_at: string;
  country?: CountryDTO | null;
  role?: MemberRole;
}

export interface RoomDTO {
  id: number;
  block: BlockRefDTO;
  room_number: string;
  capacity: number;
  occupied: number;
  free: number;
  is_full: boolean;
  has_assignments: boolean;
  residents?: ResidentDTO[];
}

export interface RoomDetailDTO {
  room: {
    id: number;
    block: BlockRefDTO;
    room_number: string;
    capacity: number;
    occupied: number;
    free: number;
  };
  residents: ResidentDTO[];
  history?: RoomAssignmentHistoryDTO[];
}

export interface RoomAssignmentHistoryDTO {
  id: string;
  member_uuid: string;
  member_id: string;
  first_name: string;
  last_name: string;
  status: 'active' | 'cancelled';
  assigned_at: string;
  cancelled_at: string | null;
  notes: string | null;
}

export interface AssignResponse {
  assignment: {
    id: string;
    room_id: number;
    member_id: string;
    status: 'active' | 'cancelled';
    assigned_at: string;
    cancelled_at: string | null;
    notes: string | null;
  };
  replaced_previous: boolean;
}

export interface MemberAccommodationDTO {
  member: {
    uuid: string;
    member_id: string;
    first_name: string;
    last_name: string;
    country: CountryDTO | null;
    role: MemberRole;
  };
  current: {
    id: string;
    block: BlockRefDTO;
    room: { id: number; room_number: string; capacity: number };
    assigned_at: string;
    assigned_by: { display_name: string } | null;
  } | null;
  history: Array<{
    id: string;
    block: BlockRefDTO | null;
    room: { id: number; room_number: string; capacity: number } | null;
    status: 'active' | 'cancelled';
    assigned_at: string;
    cancelled_at: string | null;
    notes: string | null;
  }>;
}

export interface OccupancyDTO {
  total_blocks: number;
  total_rooms: number;
  total_capacity: number;
  total_occupied: number;
  total_free: number;
  by_block: Array<{
    block: BlockRefDTO;
    rooms_count: number;
    capacity: number;
    occupied: number;
    free: number;
    /** Ratio 0..1. */
    fill_rate: number;
  }>;
  unassigned_members_count: number;
}

export interface RoomLookupParams {
  block_id: number;
  room_number: string;
  include_history?: boolean;
}

export interface AssignRequest {
  member_id: string;
  room_id: number;
  replace?: boolean;
  notes?: string;
}

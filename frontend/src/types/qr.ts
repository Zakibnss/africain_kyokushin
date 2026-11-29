import type { MemberRole } from './participant';

export interface QrCountry {
  name: string;
  iso2: string;
}

export interface QrMember {
  id: string;
  member_id: string;
  first_name: string;
  last_name: string;
  country: QrCountry | null;
  role: MemberRole;
  has_active_qr: boolean;
  qr_revoked_at: string | null;
}

export interface QrMembersResponse {
  members: QrMember[];
  total: number;
  countries: Array<{ id: number; name: string; iso2: string }>;
}

export interface QrMembersQuery {
  country_id?: number;
  role?: MemberRole;
  search?: string;
}

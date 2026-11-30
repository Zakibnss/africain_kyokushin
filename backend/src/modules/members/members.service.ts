import type { MemberRole } from '../../domain/roles';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError, badRequest, notFound } from '../../types/errors';
import { memberIdsWithActiveAssignment } from '../accommodation/accommodation.service';
import type { CreateMemberInput, MemberListQuery, UpdateMemberInput } from './members.schemas';

/**
 * Les opérations Membres (lectures, CRUD) utilisent `supabaseAdmin`.
 * Le pool `pg` reste réservé à l'import Excel et à l'affectation hébergement.
 */

export interface CountryDTO {
  id: number;
  name: string;
  iso2: string;
}

export interface MemberDTO {
  id: string;
  member_id: string;
  first_name: string;
  last_name: string;
  country: CountryDTO | null;
  role: MemberRole;
  created_at: string;
  updated_at: string;
  has_active_qr: boolean;
  qr_revoked_at: string | null;
  /** Badge « Hébergé / Non hébergé » de la liste Membres. */
  has_active_room: boolean;
}

export interface MemberHistory {
  payments_count: number;
  has_room: boolean;
  has_any_meal: boolean;
}

export interface MemberListResult {
  data: MemberDTO[];
  total: number;
  page: number;
  page_size: number;
}

interface CountryEmbed {
  id: number | string;
  name: string;
  iso2: string;
}

interface MemberRow {
  id: string;
  member_id: string;
  first_name: string;
  last_name: string;
  role: MemberRole;
  created_at: string;
  updated_at: string;
  qr_token_hash: string | null;
  qr_token_revoked_at: string | null;
  country_id: number | string | null;
  countries: CountryEmbed | null;
}

const MEMBER_SELECT =
  'id, member_id, first_name, last_name, role, created_at, updated_at, ' +
  'qr_token_hash, qr_token_revoked_at, country_id, countries(id, name, iso2)';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalize(value: string): string {
  return value
    .toLocaleLowerCase('fr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function countryDto(country: CountryEmbed | null | undefined): CountryDTO | null {
  if (!country) return null;
  return {
    id: Number(country.id),
    name: country.name,
    iso2: String(country.iso2).trim(),
  };
}

function toDto(
  row: MemberRow,
  countryOverride?: CountryDTO | null,
  hasActiveRoom = false,
): MemberDTO {
  return {
    id: row.id,
    member_id: row.member_id,
    first_name: row.first_name,
    last_name: row.last_name,
    country: countryOverride === undefined ? countryDto(row.countries) : countryOverride,
    role: row.role,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
    // `qr_token_hash` est déprécié : NULL = QR actif, NOT NULL = révoqué.
    has_active_qr: row.qr_token_revoked_at === null,
    qr_revoked_at: row.qr_token_revoked_at,
    has_active_room: hasActiveRoom,
  };
}

async function fetchMemberRows(): Promise<MemberRow[]> {
  const { data, error } = await supabaseAdmin.from('members').select(MEMBER_SELECT);
  if (error) throw new AppError(500, 'database_error', error.message);
  return (data ?? []) as unknown as MemberRow[];
}

async function findCountry(id: number): Promise<CountryDTO | null> {
  const { data, error } = await supabaseAdmin
    .from('countries')
    .select('id, name, iso2')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new AppError(500, 'database_error', error.message);
  return data ? { id: Number(data.id), name: data.name, iso2: String(data.iso2).trim() } : null;
}

export async function listCountries(): Promise<CountryDTO[]> {
  const { data, error } = await supabaseAdmin.from('countries').select('id, name, iso2').order('name');
  if (error) throw new AppError(500, 'database_error', error.message);
  return (data ?? []).map((row) => ({
    id: Number(row.id),
    name: row.name,
    iso2: String(row.iso2).trim(),
  }));
}

export async function listMembers(params: MemberListQuery): Promise<MemberListResult> {
  const [rows, assignedIds] = await Promise.all([
    fetchMemberRows(),
    memberIdsWithActiveAssignment(),
  ]);
  const search = params.search ? normalize(params.search) : '';

  const filtered = rows.filter((row) => {
    if (params.country_id !== undefined && Number(row.country_id) !== params.country_id) return false;
    if (params.role !== undefined && row.role !== params.role) return false;
    if (params.ids && params.ids.length > 0 && !params.ids.includes(row.id)) return false;
    if (params.unassigned === true && assignedIds.has(row.id)) return false;
    if (search) {
      const haystack = normalize(
        `${row.member_id} ${row.first_name} ${row.last_name} ${row.first_name} ${row.last_name}`,
      );
      if (!haystack.includes(search)) return false;
    }
    return true;
  });

  filtered.sort(
    (a, b) =>
      a.last_name.localeCompare(b.last_name, 'fr') ||
      a.first_name.localeCompare(b.first_name, 'fr') ||
      a.member_id.localeCompare(b.member_id),
  );

  const offset = (params.page - 1) * params.page_size;
  return {
    data: filtered
      .slice(offset, offset + params.page_size)
      .map((row) => toDto(row, undefined, assignedIds.has(row.id))),
    total: filtered.length,
    page: params.page,
    page_size: params.page_size,
  };
}

async function findMemberRow(id: string): Promise<MemberRow | null> {
  if (!UUID_RE.test(id)) return null;
  const { data, error } = await supabaseAdmin
    .from('members')
    .select(MEMBER_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new AppError(500, 'database_error', error.message);
  return (data as unknown as MemberRow | null) ?? null;
}

export async function getMember(
  identifier: string,
  by: 'member_id' | 'uuid' = 'uuid',
): Promise<{ member: MemberDTO; history: MemberHistory }> {
  if (by === 'uuid' && !UUID_RE.test(identifier)) {
    throw notFound('member_not_found', 'Membre introuvable.');
  }
  const { data, error } = await supabaseAdmin
    .from('members')
    .select(MEMBER_SELECT)
    .eq(by === 'member_id' ? 'member_id' : 'id', identifier)
    .maybeSingle();
  if (error) throw new AppError(500, 'database_error', error.message);
  const row = (data as unknown as MemberRow | null) ?? null;
  if (!row) throw notFound('member_not_found', 'Membre introuvable.');

  const [allocations, roomCount, mealCount] = await Promise.all([
    supabaseAdmin
      .from('payment_allocations')
      .select('id, payment_transactions(status, cancelled_at)')
      .eq('member_id', row.id),
    supabaseAdmin
      .from('room_assignments')
      .select('id', { count: 'exact', head: true })
      .eq('member_id', row.id)
      .eq('status', 'active'),
    supabaseAdmin
      .from('meal_distributions')
      .select('id', { count: 'exact', head: true })
      .eq('member_id', row.id),
  ]);
  if (allocations.error) throw new AppError(500, 'database_error', allocations.error.message);
  if (roomCount.error) throw new AppError(500, 'database_error', roomCount.error.message);
  if (mealCount.error) throw new AppError(500, 'database_error', mealCount.error.message);

  type AllocationRow = { payment_transactions: { status: string; cancelled_at: string | null } | null };
  const paymentsCount = (allocations.data ?? []).filter((item) => {
    const tx = (item as unknown as AllocationRow).payment_transactions;
    return tx?.status === 'validated' && tx.cancelled_at === null;
  }).length;
  const hasRoom = (roomCount.count ?? 0) > 0;

  return {
    member: toDto(row, undefined, hasRoom),
    history: {
      payments_count: paymentsCount,
      has_room: hasRoom,
      has_any_meal: (mealCount.count ?? 0) > 0,
    },
  };
}

export async function createMember(input: CreateMemberInput): Promise<MemberDTO> {
  const country = await findCountry(input.country_id);
  if (!country) {
    throw badRequest('country_not_found', 'Pays introuvable.', {
      country_id: input.country_id,
    });
  }

  const { data, error } = await supabaseAdmin
    .from('members')
    .insert({
      member_id: input.member_id,
      first_name: input.first_name,
      last_name: input.last_name,
      country_id: input.country_id,
      role: input.role,
    })
    .select(MEMBER_SELECT)
    .single();
  if (error) {
    if (error.code === '23505') {
      throw new AppError(409, 'member_id_exists', 'Cet identifiant membre existe déjà.', {
        member_id: input.member_id,
      });
    }
    throw new AppError(500, 'database_error', error.message);
  }
  return toDto(data as unknown as MemberRow, country, false);
}

export async function updateMember(
  id: string,
  input: UpdateMemberInput,
): Promise<{ member: MemberDTO; changes: Record<string, { from: unknown; to: unknown }> }> {
  const before = await findMemberRow(id);
  if (!before) throw notFound('member_not_found', 'Membre introuvable.');

  const patch: Record<string, unknown> = {};
  const changes: Record<string, { from: unknown; to: unknown }> = {};

  if (input.first_name !== undefined) {
    changes.first_name = { from: before.first_name, to: input.first_name };
    patch.first_name = input.first_name;
  }
  if (input.last_name !== undefined) {
    changes.last_name = { from: before.last_name, to: input.last_name };
    patch.last_name = input.last_name;
  }
  if (input.country_id !== undefined) {
    const country = await findCountry(input.country_id);
    if (!country) {
      throw badRequest('country_not_found', 'Pays introuvable.', {
        country_id: input.country_id,
      });
    }
    changes.country_id = { from: countryDto(before.countries)?.id ?? null, to: country.id };
    patch.country_id = input.country_id;
  }
  if (input.role !== undefined) {
    changes.role = { from: before.role, to: input.role };
    patch.role = input.role;
  }

  const { data, error } = await supabaseAdmin
    .from('members')
    .update(patch)
    .eq('id', id)
    .select(MEMBER_SELECT)
    .single();
  if (error) throw new AppError(500, 'database_error', error.message);

  const countryOverride =
    input.country_id !== undefined ? await findCountry(input.country_id) : countryDto(before.countries);
  const hasRoom = (await memberIdsWithActiveAssignment()).has(id);
  return { member: toDto(data as unknown as MemberRow, countryOverride, hasRoom), changes };
}

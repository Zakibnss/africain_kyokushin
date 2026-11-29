import * as XLSX from 'xlsx';
import { MEAL_TYPES, type MemberRole, type MealType } from '../../domain/roles';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError, badRequest, notFound } from '../../types/errors';
import { algiersDate, algiersDateTime } from '../../utils/time';
import type {
  ExportQuery,
  HistoryQuery,
  ReportsQuery,
  StatusQuery,
  ValidateMealInput,
} from './catering.schemas';

/**
 * Phase 4 — Restauration.
 * Aucun `pg` ici : l'écriture atomique passe exclusivement par la RPC Postgres
 * `public.validate_meal` appelée avec `supabaseAdmin.rpc`. Toutes les lectures
 * utilisent également `supabaseAdmin`.
 */

interface DbError {
  message: string;
  code?: string;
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
  country_id: number | string | null;
  role: MemberRole;
  countries: CountryEmbed | null;
}

interface DistributionRow {
  id: string;
  member_id: string;
  meal_date: string;
  meal: MealType;
  validated_at: string;
  validated_by: string | null;
  notes: string | null;
}

interface ProfileRow {
  user_id: string;
  display_name: string | null;
}

interface RpcResultRow {
  inserted: boolean;
  distribution_id: string;
  validated_at: string;
}

interface MemberSelector {
  column: 'id' | 'member_id';
  value: string;
}

export interface CountryDTO {
  id: number;
  name: string;
  iso2: string;
}

/** `member_id` = UUID interne, `member_code` = code fonctionnel KYO-XXX. */
export interface CateringMemberDTO {
  member_id: string;
  member_code: string;
  first_name: string;
  last_name: string;
  country: CountryDTO | null;
  role: MemberRole;
}

export interface DistributionDTO {
  id: string;
  member_id: string;
  meal_date: string;
  meal: MealType;
  validated_at: string;
}

export interface ValidateResult {
  inserted: boolean;
  distribution: DistributionDTO;
  member: CateringMemberDTO;
  /** Sur conflit uniquement : nom du validateur d'origine (pas de l'agent courant). */
  validated_by_name?: string;
}

export interface MealStatusDTO {
  member: CateringMemberDTO;
  meal_date: string;
  meal: MealType;
  status: 'not_distributed' | 'distributed';
  validated_at?: string;
  validated_by_name?: string;
}

export interface ReportedDistributionDTO extends DistributionDTO {
  member_code: string;
  first_name: string;
  last_name: string;
  country: CountryDTO | null;
  role: MemberRole;
  validated_by_name: string;
}

export interface NotDistributedDTO extends CateringMemberDTO {}

export interface MealTotal {
  distributed: number;
  remaining: number;
  total_expected: number;
}

export type MealTotals = Record<MealType, MealTotal>;

export interface ReportPagination {
  page: number;
  page_size: number;
  total_distributed: number;
  total_not_distributed: number;
  total_pages: number;
}

export interface ReportDTO {
  date: string;
  totals: MealTotals;
  distributions?: ReportedDistributionDTO[];
  not_distributed?: NotDistributedDTO[];
  pagination?: ReportPagination;
}

export interface HistoryDTO {
  member: CateringMemberDTO;
  from_date: string;
  to_date: string;
  distributions: Array<DistributionDTO & { validated_by_name: string; notes: string | null }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MEMBER_SELECT = 'id, member_id, first_name, last_name, country_id, role, countries(id, name, iso2)';
const DISTRIBUTION_SELECT =
  'id, member_id, meal_date, meal, validated_at, validated_by, notes';

function failDatabase(error: DbError): never {
  throw new AppError(500, 'database_error', error.message);
}

function unwrap<T>(result: { data: T | null; error: DbError | null }): T | null {
  if (result.error) failDatabase(result.error);
  return result.data;
}

function unwrapList<T>(result: { data: T[] | null; error: DbError | null }): T[] {
  if (result.error) failDatabase(result.error);
  return result.data ?? [];
}

function iso(value: string | Date): string {
  return new Date(value).toISOString();
}

/** Arithmeticétique calendaire pure (pas `new Date().toISOString()` sur maintenant). */
function utcDay(value: string): number {
  const [year, month, day] = value.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

function formatDay(days: number): string {
  const date = new Date(days * 86_400_000);
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDate(value: string, days: number): string {
  return formatDay(utcDay(value) + days);
}

function daysBetween(from: string, to: string): number {
  return utcDay(to) - utcDay(from);
}

function assertDateRange(mealDate: string): void {
  const today = algiersDate();
  const offset = daysBetween(today, mealDate);
  if (offset < -7 || offset > 7) {
    throw badRequest(
      'date_out_of_range',
      'La date doit être comprise entre J-7 et J+7 (Africa/Algiers).',
      { meal_date: mealDate, today, min_date: shiftDate(today, -7), max_date: shiftDate(today, 7) },
    );
  }
}

function selectorOf(input: { member_id?: string; member_code?: string }): MemberSelector {
  if (input.member_id) return { column: 'id', value: input.member_id };
  if (input.member_code) {
    return { column: 'member_id', value: input.member_code.trim().toUpperCase() };
  }
  throw badRequest('invalid_member', 'Fournissez member_id ou member_code.');
}

function countryDto(country: CountryEmbed | null | undefined): CountryDTO | null {
  if (!country) return null;
  return {
    id: Number(country.id),
    name: country.name,
    iso2: String(country.iso2).trim(),
  };
}

function memberDto(member: MemberRow): CateringMemberDTO {
  return {
    member_id: member.id,
    member_code: member.member_id,
    first_name: member.first_name,
    last_name: member.last_name,
    country: countryDto(member.countries),
    role: member.role,
  };
}

function sortByName<T extends { last_name: string; first_name: string }>(items: T[]): T[] {
  return items.sort(
    (a, b) =>
      a.last_name.localeCompare(b.last_name, 'fr') ||
      a.first_name.localeCompare(b.first_name, 'fr'),
  );
}

async function fetchMemberRows(): Promise<MemberRow[]> {
  return unwrapList<MemberRow>(await supabaseAdmin.from('members').select(MEMBER_SELECT));
}

async function fetchProfiles(): Promise<Map<string, string>> {
  const rows = unwrapList<ProfileRow>(
    await supabaseAdmin.from('profiles').select('user_id, display_name'),
  );
  return new Map(
    rows.map((row) => [row.user_id, row.display_name?.trim() || 'Utilisateur inconnu']),
  );
}

async function findMemberRow(selector: MemberSelector): Promise<MemberRow | null> {
  if (selector.column === 'id' && !UUID_RE.test(selector.value)) return null;
  return unwrap<MemberRow | null>(
    await supabaseAdmin.from('members').select(MEMBER_SELECT).eq(selector.column, selector.value).maybeSingle(),
  );
}

async function resolveMember(input: { member_id?: string; member_code?: string }): Promise<MemberRow> {
  const member = await findMemberRow(selectorOf(input));
  if (!member) throw notFound('member_not_found', 'Participant introuvable.');
  return member;
}

/**
 * CŒUR MÉTIER — une seule RPC, atomique. Jamais de SELECT avant INSERT :
 * `ON CONFLICT ... DO NOTHING RETURNING` dans `public.validate_meal` garantit
 * qu'un seul des deux postes simultanés obtient `inserted = true`.
 */
export async function validateMeal(
  input: ValidateMealInput,
  actorId: string,
): Promise<ValidateResult> {
  const member = await resolveMember(input);
  assertDateRange(input.meal_date);

  const { data, error } = await supabaseAdmin.rpc('validate_meal', {
    p_member_id: member.id,
    p_meal_date: input.meal_date,
    p_meal: input.meal,
    p_validated_by: actorId,
    p_notes: input.notes ?? null,
  });
  if (error) failDatabase(error);

  const rows = (data ?? []) as RpcResultRow[];
  const result = rows[0];
  if (!result) throw new AppError(500, 'database_error', 'La RPC validate_meal n’a rien renvoyé.');

  const inserted = result.inserted === true;
  let validatedByName: string | undefined;
  if (!inserted) {
    // Conflit : la ligne existe déjà. Cette lecture est POSTérieure à la RPC
    // (jamais de SELECT avant INSERT) et sert uniquement au message 409.
    const existing = unwrap<{ validated_by: string | null } | null>(
      await supabaseAdmin
        .from('meal_distributions')
        .select('validated_by')
        .eq('id', result.distribution_id)
        .maybeSingle(),
    );
    if (existing?.validated_by) {
      const profile = unwrap<ProfileRow | null>(
        await supabaseAdmin
          .from('profiles')
          .select('user_id, display_name')
          .eq('user_id', existing.validated_by)
          .maybeSingle(),
      );
      validatedByName = profile?.display_name?.trim() || 'Utilisateur inconnu';
    }
  }

  return {
    inserted,
    distribution: {
      id: result.distribution_id,
      member_id: member.id,
      meal_date: input.meal_date,
      meal: input.meal,
      validated_at: iso(result.validated_at),
    },
    member: memberDto(member),
    validated_by_name: validatedByName,
  };
}

/** Preview UX uniquement : aucune écriture, aucun audit. */
export async function getMealStatus(input: StatusQuery): Promise<MealStatusDTO> {
  const member = await resolveMember(input);
  const row = unwrap<DistributionRow | null>(
    await supabaseAdmin
      .from('meal_distributions')
      .select(DISTRIBUTION_SELECT)
      .eq('member_id', member.id)
      .eq('meal_date', input.meal_date)
      .eq('meal', input.meal)
      .maybeSingle(),
  );

  let validatedByName: string | undefined;
  if (row?.validated_by) {
    const profile = unwrap<ProfileRow | null>(
      await supabaseAdmin
        .from('profiles')
        .select('user_id, display_name')
        .eq('user_id', row.validated_by)
        .maybeSingle(),
    );
    validatedByName = profile?.display_name?.trim() || 'Utilisateur inconnu';
  }

  return {
    member: memberDto(member),
    meal_date: input.meal_date,
    meal: input.meal,
    status: row ? 'distributed' : 'not_distributed',
    validated_at: row ? iso(row.validated_at) : undefined,
    validated_by_name: validatedByName,
  };
}

interface ReportData {
  expected: MemberRow[];
  distributions: DistributionRow[];
  names: Map<string, string>;
}

async function collectReportData(
  date: string,
  meal?: MealType,
  role?: MemberRole,
): Promise<ReportData> {
  const [allMembers, allProfiles] = await Promise.all([fetchMemberRows(), fetchProfiles()]);
  const expected = role ? allMembers.filter((member) => member.role === role) : allMembers;
  const expectedIds = new Set(expected.map((member) => member.id));

  const result = meal
    ? await supabaseAdmin
        .from('meal_distributions')
        .select(DISTRIBUTION_SELECT)
        .eq('meal_date', date)
        .eq('meal', meal)
    : await supabaseAdmin
        .from('meal_distributions')
        .select(DISTRIBUTION_SELECT)
        .eq('meal_date', date);

  return {
    expected,
    distributions: unwrapList<DistributionRow>(result).filter((row) => expectedIds.has(row.member_id)),
    names: allProfiles,
  };
}

function emptyTotals(totalExpected: number): MealTotals {
  return {
    breakfast: { distributed: 0, remaining: totalExpected, total_expected: totalExpected },
    lunch: { distributed: 0, remaining: totalExpected, total_expected: totalExpected },
    dinner: { distributed: 0, remaining: totalExpected, total_expected: totalExpected },
  };
}

export async function getReport(query: ReportsQuery): Promise<ReportDTO> {
  // On charge les 3 repas même quand `meal` est fourni : les `totals`
  // doivent toujours couvrir petit-déjeuner, déjeuner et dîner.
  const { expected, distributions, names } = await collectReportData(query.date, undefined, query.role);
  const expectedById = new Map(expected.map((member) => [member.id, member]));
  const servedByMeal = new Map<MealType, Set<string>>(
    MEAL_TYPES.map((meal) => [meal, new Set<string>()]),
  );
  const totals = emptyTotals(expected.length);

  for (const row of distributions) {
    totals[row.meal].distributed += 1;
    servedByMeal.get(row.meal)?.add(row.member_id);
  }
  for (const meal of MEAL_TYPES) {
    totals[meal].remaining = expected.length - totals[meal].distributed;
  }

  const report: ReportDTO = { date: query.date, totals };
  if (!query.meal) return report;

  const distributedList: ReportedDistributionDTO[] = distributions
    .filter((row) => row.meal === query.meal)
    .map((row) => {
      const member = expectedById.get(row.member_id);
      return {
        id: row.id,
        member_id: row.member_id,
        member_code: member?.member_id ?? '',
        first_name: member?.first_name ?? '',
        last_name: member?.last_name ?? '',
        country: countryDto(member?.countries),
        role: member?.role ?? 'athlete',
        validated_at: iso(row.validated_at),
        validated_by_name: row.validated_by ? names.get(row.validated_by) ?? 'Utilisateur inconnu' : 'Utilisateur inconnu',
        meal_date: row.meal_date,
        meal: row.meal,
      };
    })
    .sort((a, b) => b.validated_at.localeCompare(a.validated_at));

  const servedIds = servedByMeal.get(query.meal) ?? new Set<string>();
  const notDistributedList = sortByName(
    expected.filter((member) => !servedIds.has(member.id)).map(memberDto),
  );

  const offset = (query.page - 1) * query.page_size;
  report.distributions = distributedList.slice(offset, offset + query.page_size);
  report.not_distributed = notDistributedList.slice(offset, offset + query.page_size);
  report.pagination = {
    page: query.page,
    page_size: query.page_size,
    total_distributed: distributedList.length,
    total_not_distributed: notDistributedList.length,
    total_pages: Math.max(
      1,
      Math.ceil(distributedList.length / query.page_size),
      Math.ceil(notDistributedList.length / query.page_size),
    ),
  };
  return report;
}

/** Historique d'un membre sur une fenêtre max de 60 jours (Africa/Algiers). */
export async function getHistory(query: HistoryQuery): Promise<HistoryDTO> {
  const member = await resolveMember(query);
  const today = algiersDate();
  const fromDate = query.from_date ?? shiftDate(today, -7);
  const toDate = query.to_date ?? today;
  if (daysBetween(fromDate, toDate) > 60) {
    throw badRequest('range_too_large', 'La période ne peut pas dépasser 60 jours.', {
      from_date: fromDate,
      to_date: toDate,
    });
  }
  if (daysBetween(fromDate, toDate) < 0) {
    throw badRequest('invalid_range', 'from_date doit être antérieure à to_date.', {
      from_date: fromDate,
      to_date: toDate,
    });
  }

  const rows = unwrapList<DistributionRow>(
    await supabaseAdmin
      .from('meal_distributions')
      .select(DISTRIBUTION_SELECT)
      .eq('member_id', member.id)
      .gte('meal_date', fromDate)
      .lte('meal_date', toDate)
      .order('validated_at', { ascending: false }),
  );
  const names = await fetchProfiles();

  return {
    member: memberDto(member),
    from_date: fromDate,
    to_date: toDate,
    distributions: rows.map((row) => ({
      id: row.id,
      member_id: row.member_id,
      meal_date: row.meal_date,
      meal: row.meal,
      validated_at: iso(row.validated_at),
      validated_by_name: row.validated_by ? names.get(row.validated_by) ?? 'Utilisateur inconnu' : 'Utilisateur inconnu',
      notes: row.notes,
    })),
  };
}

/** Export .xlsx : deux feuilles, horodatages convertis en Africa/Algiers. */
export async function exportMealsAsXlsx(query: ExportQuery): Promise<Buffer> {
  const { expected, distributions, names } = await collectReportData(query.date, query.meal);
  const expectedById = new Map(expected.map((member) => [member.id, member]));
  const servedIds = new Set(distributions.map((row) => row.member_id));

  const distributedRows: Array<Array<string>> = distributions
    .slice()
    .sort((a, b) => b.validated_at.localeCompare(a.validated_at))
    .map((row) => {
      const member = expectedById.get(row.member_id);
      return [
        member?.member_id ?? '',
        member?.first_name ?? '',
        member?.last_name ?? '',
        member?.countries?.name ?? '',
        member?.role ?? '',
        algiersDateTime(new Date(row.validated_at)),
        row.validated_by ? names.get(row.validated_by) ?? 'Utilisateur inconnu' : 'Utilisateur inconnu',
      ];
    });

  const notDistributedRows: Array<Array<string>> = sortByName(
    expected.filter((member) => !servedIds.has(member.id)),
  ).map((member) => [
    member.member_id,
    member.first_name,
    member.last_name,
    member.countries?.name ?? '',
    member.role,
  ]);

  const sheetDistributed = XLSX.utils.aoa_to_sheet([
    ['ID', 'Prénom', 'Nom', 'Pays', 'Rôle', 'Heure', 'Validé par'],
    ...distributedRows,
  ]);
  sheetDistributed['!cols'] = [
    { wch: 16 }, { wch: 24 }, { wch: 24 }, { wch: 22 }, { wch: 14 }, { wch: 20 }, { wch: 28 },
  ];

  const sheetMissing = XLSX.utils.aoa_to_sheet([
    ['ID', 'Prénom', 'Nom', 'Pays', 'Rôle'],
    ...notDistributedRows,
  ]);
  sheetMissing['!cols'] = [{ wch: 16 }, { wch: 24 }, { wch: 24 }, { wch: 22 }, { wch: 14 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheetDistributed, 'Distribués');
  XLSX.utils.book_append_sheet(workbook, sheetMissing, 'Non distribués');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

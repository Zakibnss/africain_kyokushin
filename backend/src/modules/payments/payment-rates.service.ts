import type { MemberRole } from '../../domain/roles';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError, badRequest, conflict, notFound } from '../../types/errors';
import { algiersDate } from '../../utils/time';
import type { CreateRateInput, ListRatesQuery, UpdateRateInput } from './payments.schemas';

/**
 * CRUD des tarifs : SupabaseAdmin, une seule table à la fois.
 * Aucune suppression physique : `DELETE /rates/:id` désactive seulement.
 */

export type RateCurrency = 'DZD' | 'EUR';

export interface PaymentRateDTO {
  id: number;
  payment_type: { code: string; label: string };
  country: { id: number; name: string; iso2: string } | null;
  member_role: MemberRole | null;
  amount: number;
  currency: RateCurrency;
  valid_from: string;
  valid_to: string | null;
  active: boolean;
}

interface TypeRow {
  id: number | string;
  code: string;
  label: string;
  active?: boolean;
}

interface CountryRow {
  id: number | string;
  name: string;
  iso2: string;
}

interface RateRow {
  id: number | string;
  country_id: number | string | null;
  member_role: string | null;
  amount: number | string;
  currency: string;
  valid_from: string;
  valid_to: string | null;
  active: boolean;
  payment_type: TypeRow | TypeRow[] | null;
  country: CountryRow | CountryRow[] | null;
}

interface RateScope {
  payment_type_id: number;
  country_id: number | null;
  member_role: string | null;
  valid_from: string;
  valid_to: string | null;
  active: boolean;
}

const RATE_SELECT =
  'id, country_id, member_role, amount, currency, valid_from, valid_to, active, ' +
  'payment_type:payment_types(id, code, label), country:countries(id, name, iso2)';

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function databaseError(message: string): AppError {
  return new AppError(500, 'database_error', message);
}

function mapRate(row: RateRow): PaymentRateDTO {
  const paymentType = one(row.payment_type);
  const country = one(row.country);
  return {
    id: Number(row.id),
    payment_type: {
      code: paymentType?.code ?? '',
      label: paymentType?.label ?? '',
    },
    country: country
      ? { id: Number(country.id), name: country.name, iso2: country.iso2.trim() }
      : null,
    member_role: (row.member_role as MemberRole | null) ?? null,
    amount: Number(row.amount),
    currency: row.currency.trim() as RateCurrency,
    valid_from: row.valid_from,
    valid_to: row.valid_to ?? null,
    active: row.active === true,
  };
}

function validatePeriod(validFrom: string, validTo: string | null): void {
  if (validTo !== null && validTo < validFrom) {
    throw badRequest('invalid_period', 'valid_to doit être postérieure ou égale à valid_from.');
  }
}

async function findType(code: string): Promise<TypeRow> {
  const { data, error } = await supabaseAdmin
    .from('payment_types')
    .select('id, code, label, active')
    .eq('code', code)
    .maybeSingle();
  if (error) throw databaseError('Impossible de charger le type de paiement.');
  if (!data || data.active !== true) {
    throw badRequest('invalid_payment_type', 'Type de paiement inconnu ou inactif.');
  }
  return data as TypeRow;
}

async function assertCountryExists(countryId: number): Promise<void> {
  const { data, error } = await supabaseAdmin
    .from('countries')
    .select('id')
    .eq('id', countryId)
    .maybeSingle();
  if (error) throw databaseError('Impossible de vérifier le pays.');
  if (!data) throw badRequest('country_not_found', 'Pays introuvable.');
}

async function assertNoOverlap(scope: RateScope, excludeId?: number): Promise<void> {
  if (!scope.active) return;

  let query = supabaseAdmin
    .from('payment_rates')
    .select(RATE_SELECT)
    .eq('payment_type_id', scope.payment_type_id)
    .eq('active', true);

  if (excludeId !== undefined) query = query.neq('id', excludeId);
  if (scope.country_id === null) query = query.is('country_id', null);
  else query = query.eq('country_id', scope.country_id);
  if (scope.member_role === null) query = query.is('member_role', null);
  else query = query.eq('member_role', scope.member_role);

  const { data, error } = await query;
  if (error) throw databaseError('Impossible de vérifier les chevauchements de tarifs.');

  for (const raw of (data ?? []) as unknown as RateRow[]) {
    const existing = mapRate(raw);
    const startsBefore = existing.valid_to === null || existing.valid_to >= scope.valid_from;
    const endsAfter = scope.valid_to === null || scope.valid_to >= existing.valid_from;
    if (startsBefore && endsAfter) {
      throw conflict(
        'rate_overlap',
        'Un tarif actif couvre déjà cette période pour le même type, pays et rôle.',
        { existing },
      );
    }
  }
}

async function findRate(id: number): Promise<RateRow> {
  const { data, error } = await supabaseAdmin
    .from('payment_rates')
    .select(RATE_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throw databaseError('Impossible de charger le tarif.');
  if (!data) throw notFound('rate_not_found', 'Tarif introuvable.');
  return data as unknown as RateRow;
}

export async function listRates(query: ListRatesQuery): Promise<PaymentRateDTO[]> {
  let request = supabaseAdmin.from('payment_rates').select(RATE_SELECT);

  if (query.payment_type_code) {
    const type = await findType(query.payment_type_code);
    request = request.eq('payment_type_id', Number(type.id));
  }
  if (query.country_id !== undefined) request = request.eq('country_id', query.country_id);
  if (query.member_role !== undefined) request = request.eq('member_role', query.member_role);
  if (query.active !== undefined) request = request.eq('active', query.active);

  const { data, error } = await request.order('valid_from', { ascending: false }).order('id', { ascending: false });
  if (error) throw databaseError('Impossible de charger les tarifs.');
  return ((data ?? []) as unknown as RateRow[]).map(mapRate);
}

export async function createRate(input: CreateRateInput): Promise<PaymentRateDTO> {
  const type = await findType(input.payment_type_code);
  const countryId = input.country_id ?? null;
  if (countryId !== null) await assertCountryExists(countryId);

  const validFrom = input.valid_from ?? algiersDate();
  const validTo = input.valid_to ?? null;
  validatePeriod(validFrom, validTo);

  await assertNoOverlap({
    payment_type_id: Number(type.id),
    country_id: countryId,
    member_role: input.member_role ?? null,
    valid_from: validFrom,
    valid_to: validTo,
    active: true,
  });

  const { data, error } = await supabaseAdmin
    .from('payment_rates')
    .insert({
      payment_type_id: Number(type.id),
      country_id: countryId,
      member_role: input.member_role ?? null,
      amount: input.amount,
      currency: input.currency ?? 'DZD',
      valid_from: validFrom,
      valid_to: validTo,
      active: true,
    })
    .select(RATE_SELECT)
    .single();
  if (error || !data) throw databaseError('Impossible de créer le tarif.');
  return mapRate(data as unknown as RateRow);
}

export async function updateRate(id: number, input: UpdateRateInput): Promise<PaymentRateDTO> {
  const current = await findRate(id);
  const currentCountry = one(current.country);

  const amount = input.amount ?? Number(current.amount);
  const currency = input.currency ?? current.currency.trim();
  const validFrom = input.valid_from ?? current.valid_from;
  const validTo = 'valid_to' in input ? (input.valid_to ?? null) : (current.valid_to ?? null);
  const active = input.active ?? current.active === true;
  validatePeriod(validFrom, validTo);

  await assertNoOverlap(
    {
      payment_type_id: Number(one(current.payment_type)?.id),
      country_id: currentCountry ? Number(currentCountry.id) : null,
      member_role: current.member_role,
      valid_from: validFrom,
      valid_to: validTo,
      active,
    },
    id,
  );

  const { data, error } = await supabaseAdmin
    .from('payment_rates')
    .update({
      amount,
      currency,
      valid_from: validFrom,
      valid_to: validTo,
      active,
    })
    .eq('id', id)
    .select(RATE_SELECT)
    .single();
  if (error || !data) throw databaseError('Impossible de modifier le tarif.');
  return mapRate(data as unknown as RateRow);
}

export async function deactivateRate(id: number): Promise<PaymentRateDTO> {
  await findRate(id);
  const { data, error } = await supabaseAdmin
    .from('payment_rates')
    .update({ active: false })
    .eq('id', id)
    .select(RATE_SELECT)
    .single();
  if (error || !data) throw databaseError('Impossible de désactiver le tarif.');
  return mapRate(data as unknown as RateRow);
}

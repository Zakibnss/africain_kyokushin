import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/supabaseAdmin', async () => {
  const { fakeSupabase } = await import('./helpers/mocks');
  return { supabaseAdmin: fakeSupabase() };
});

import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { validateMeal } from '../src/modules/catering/catering.service';
import { algiersDate } from '../src/utils/time';
import { chain } from './helpers/mocks';

const MEMBER_ID = '33333333-3333-4333-8333-333333333333';
const ACTOR = '44444444-4444-4444-8444-444444444444';
const memberRow = {
  id: MEMBER_ID,
  member_id: 'KYO-001',
  first_name: 'Amina',
  last_name: 'Benzaid',
  country_id: '1',
  role: 'athlete',
  countries: { id: 1, name: 'Algérie', iso2: 'DZ' },
};

function fromMock(extra: Record<string, unknown> = {}) {
  const tables: Record<string, unknown> = {
    members: memberRow,
    meal_distributions: { id: 'dist-1', validated_by: ACTOR },
    profiles: { user_id: ACTOR, display_name: 'Agent Restauration' },
    ...extra,
  };
  vi.mocked(supabaseAdmin.from).mockImplementation((table: string) =>
    chain({ data: tables[table] ?? null }) as never,
  );
}

describe('C.2 — concurrence restauration (RPC atomique, sans SELECT avant INSERT)', () => {
  beforeEach(() => {
    vi.mocked(supabaseAdmin.from).mockReset();
    vi.mocked(supabaseAdmin.rpc).mockReset();
    fromMock();
  });

  it('un seul des deux postes obtient inserted=true pour le même repas', async () => {
    const now = new Date().toISOString();
    let calls = 0;
    vi.mocked(supabaseAdmin.rpc).mockImplementation(async () => {
      calls += 1;
      return {
        data: [{
          inserted: calls === 1,
          distribution_id: 'dist-1',
          validated_at: now,
        }],
        error: null,
      };
    });

    const [first, second] = await Promise.all([
      validateMeal({ member_id: MEMBER_ID, meal_date: algiersDate(), meal: 'lunch' }, ACTOR),
      validateMeal({ member_code: 'KYO-001', meal_date: algiersDate(), meal: 'lunch' }, 'other-actor'),
    ]);

    expect([first.inserted, second.inserted].filter(Boolean)).toHaveLength(1);
    expect(supabaseAdmin.rpc).toHaveBeenCalledTimes(2);
    expect(supabaseAdmin.rpc).toHaveBeenCalledWith('validate_meal', expect.objectContaining({
      p_member_id: MEMBER_ID,
      p_meal: 'lunch',
    }));
    const conflictResult = first.inserted ? second : first;
    expect(conflictResult.validated_by_name).toBe('Agent Restauration');
  });

  it('ne lit jamais meal_distributions avant la RPC (pas de TOCTOU)', async () => {
    vi.mocked(supabaseAdmin.rpc).mockResolvedValue({
      data: [{ inserted: false, distribution_id: 'dist-1', validated_at: new Date().toISOString() }],
      error: null,
    });

    await validateMeal({ member_id: MEMBER_ID, meal_date: algiersDate(), meal: 'dinner' }, ACTOR);

    const fromCalls = vi.mocked(supabaseAdmin.from).mock.calls.map((call) => call[0]);
    const rpcOrder = vi.mocked(supabaseAdmin.rpc).mock.invocationCallOrder[0]!;
    const distributionsReadOrder = vi.mocked(supabaseAdmin.from).mock.invocationCallOrder[
      fromCalls.indexOf('meal_distributions')
    ]!;
    expect(fromCalls).toContain('meal_distributions');
    expect(rpcOrder).toBeLessThan(distributionsReadOrder);
  });

  it('insère via la RPC et renvoie le member DTO sans pays manquant', async () => {
    const now = new Date().toISOString();
    vi.mocked(supabaseAdmin.rpc).mockResolvedValue({
      data: [{ inserted: true, distribution_id: 'dist-2', validated_at: now }],
      error: null,
    });

    const result = await validateMeal(
      { member_code: 'kyo-001', meal_date: algiersDate(), meal: 'breakfast' },
      ACTOR,
    );

    expect(result.inserted).toBe(true);
    expect(result.member.member_code).toBe('KYO-001');
    expect(result.member.country).toEqual({ id: 1, name: 'Algérie', iso2: 'DZ' });
    expect(result.distribution.validated_at).toBe(now);
    expect(result.validated_by_name).toBeUndefined();
  });

  it('rejette une date hors de la fenêtre J-7/J+7', async () => {
    await expect(
      validateMeal({ member_id: MEMBER_ID, meal_date: '2020-01-01', meal: 'lunch' }, ACTOR),
    ).rejects.toMatchObject({ status: 400, code: 'date_out_of_range' });
    expect(supabaseAdmin.rpc).not.toHaveBeenCalled();
  });
});

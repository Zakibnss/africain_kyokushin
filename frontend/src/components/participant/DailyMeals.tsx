import clsx from 'clsx';
import type { MealStatus } from '../../types/participant';

interface MealsToday {
  date: string;
  breakfast: MealStatus;
  lunch: MealStatus;
  dinner: MealStatus;
}

function formatDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

function MealRow({ label, status }: { label: string; status: MealStatus }): React.JSX.Element {
  const distributed = status === 'distributed';
  return (
    <div className="flex items-center justify-between border-b border-slate-100 py-3 last:border-0">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <span
        aria-label={`${label} : ${distributed ? 'Distribué' : 'Non distribué'}`}
        className={clsx(
          'rounded-full px-2.5 py-1 text-xs font-semibold',
          distributed ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600',
        )}
      >
        {distributed ? 'Distribué' : 'Non distribué'}
      </span>
    </div>
  );
}

export function DailyMeals({ meals }: { meals: MealsToday }): React.JSX.Element {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        B. Restauration — Repas du {formatDate(meals.date)}
      </h2>
      <div className="mt-3">
        <MealRow label="Petit-déjeuner" status={meals.breakfast} />
        <MealRow label="Déjeuner" status={meals.lunch} />
        <MealRow label="Dîner" status={meals.dinner} />
      </div>
      <p className="mt-3 text-xs text-slate-400">
        Mise à jour automatique à minuit (Africa/Algiers).
      </p>
    </section>
  );
}

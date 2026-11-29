import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { PageShell, Spinner } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { accommodationService } from '../../services/accommodationService';
import { apiMessage } from '../../utils/apiMessage';

function KpiCard({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-bold text-slate-900">{value}</p>
    </div>
  );
}

function fillColor(rate: number): string {
  if (rate > 0.9) return 'bg-rose-500';
  if (rate >= 0.7) return 'bg-amber-500';
  return 'bg-emerald-500';
}

export function AccommodationHomePage(): React.JSX.Element {
  const { hasAnyRole } = useAuth();
  const canManage = hasAnyRole(['admin', 'accommodation_manager']);
  const occupancyQuery = useQuery({
    queryKey: ['accommodation', 'occupancy'],
    queryFn: () => accommodationService.occupancy(),
  });
  const data = occupancyQuery.data;

  const actions = (
    <div className="flex flex-wrap gap-2">
      <Link
        to="/accommodation/assign"
        className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
      >
        Affecter une chambre
      </Link>
      <Link
        to="/accommodation/search"
        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
      >
        Rechercher un hébergement
      </Link>
      {canManage && (
        <Link
          to="/accommodation/blocks"
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Gérer blocs &amp; chambres
        </Link>
      )}
    </div>
  );

  return (
    <PageShell
      title="Hébergement"
      subtitle="Blocs, chambres, affectations et capacité"
      actions={actions}
    >
      {occupancyQuery.isLoading && <Spinner />}
      {occupancyQuery.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Impossible de charger l’occupation : {apiMessage(occupancyQuery.error)}.
        </p>
      )}

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Blocs" value={String(data.total_blocks)} />
            <KpiCard label="Chambres" value={String(data.total_rooms)} />
            <KpiCard label="Capacité totale" value={String(data.total_capacity)} />
            <KpiCard
              label="Occupation"
              value={`${data.total_occupied}/${data.total_capacity}`}
            />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <h2 className="text-lg font-semibold text-slate-900">Occupation par bloc</h2>
              {data.by_block.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">Aucun bloc déclaré.</p>
              ) : (
                <div className="mt-4 space-y-4">
                  {data.by_block.map((item) => (
                    <div key={item.block.id}>
                      <div className="flex justify-between text-sm">
                        <span className="font-medium text-slate-800">{item.block.name}</span>
                        <span className="text-slate-500">
                          {item.occupied}/{item.capacity} · {Math.round(item.fill_rate * 100)} %
                        </span>
                      </div>
                      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${fillColor(item.fill_rate)}`}
                          style={{ width: `${Math.min(100, item.fill_rate * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <aside className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-slate-600">Membres non affectés</p>
                <p className="mt-1 text-3xl font-bold text-slate-900">
                  {data.unassigned_members_count}
                </p>
                <Link
                  to="/members?unassigned=true"
                  className="mt-3 inline-flex text-sm font-semibold text-orange-700 hover:underline"
                >
                  Voir les membres non hébergés →
                </Link>
              </div>
              {canManage && (
                <button
                  type="button"
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  onClick={() => void accommodationService.downloadRooms().catch(() => undefined)}
                >
                  Exporter l’état d’hébergement (.xlsx)
                </button>
              )}
            </aside>
          </div>
        </>
      )}
    </PageShell>
  );
}

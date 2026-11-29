export function AccommodationInfo({
  accommodation,
}: {
  accommodation: { block: string; room: string } | null;
}): React.JSX.Element {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        C. Hébergement
      </h2>
      {accommodation ? (
        <div className="mt-4 flex flex-wrap gap-6">
          <div>
            <p className="text-xs text-slate-500">Bloc</p>
            <p className="font-medium text-slate-900">{accommodation.block}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Chambre</p>
            <p className="font-medium text-slate-900">{accommodation.room}</p>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-slate-500">Aucune chambre attribuée</p>
      )}
    </section>
  );
}

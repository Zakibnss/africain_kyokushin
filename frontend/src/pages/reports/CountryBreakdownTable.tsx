import clsx from 'clsx';
import { useState } from 'react';
import { TYPE_HEADER_LABELS } from '../payment-status/constants';
import type { PaymentCode } from '../../types/participant';
import { formatAmount } from '../../types/payment';
import type { FinancialReport, ReportCountryBreakdown } from '../../types/report';

function labelFor(report: FinancialReport, code: string): string {
  return (
    report.by_type.find((row) => row.payment_type_code === code)?.payment_type_label ??
    TYPE_HEADER_LABELS[code as PaymentCode] ??
    code
  );
}

function countryTypeReceived(country: ReportCountryBreakdown, code: string): number {
  return country.by_type.find((row) => row.payment_type_code === code)?.received ?? 0;
}

export function CountryBreakdownTable({ report }: { report: FinancialReport }): React.JSX.Element {
  const [expanded, setExpanded] = useState<number | null>(null);
  const codes = report.filters.payment_type_codes;
  const { summary } = report;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="reports-table w-full text-left text-sm">
          <caption className="px-3 py-3 text-left text-sm font-semibold text-slate-700">
            Répartition par pays (montants reçus par type)
          </caption>
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-3 py-3">Pays</th>
              {codes.map((code) => (
                <th scope="col" key={code} className="px-3 py-3 text-right">
                  {labelFor(report, code)}
                </th>
              ))}
              <th scope="col" className="px-3 py-3 text-right">Total attendu</th>
              <th scope="col" className="px-3 py-3 text-right">Total reçu</th>
              <th scope="col" className="px-3 py-3 text-right">Reste</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.by_country.length === 0 && (
              <tr>
                <td colSpan={codes.length + 4} className="px-4 py-8 text-center text-slate-500">
                  Aucun pays concerné par ces filtres.
                </td>
              </tr>
            )}
            {report.by_country.map((country) => (
              <ReportCountryRows
                key={country.country_id}
                country={country}
                codes={codes}
                report={report}
                expanded={expanded === country.country_id}
                onToggle={() => setExpanded((current) => (current === country.country_id ? null : country.country_id))}
              />
            ))}
          </tbody>
          <tfoot className="bg-slate-50 font-bold text-slate-900">
            <tr>
              <th scope="row" className="px-3 py-3 text-left">Total général</th>
              {codes.map((code) => (
                <td key={code} className="px-3 py-3 text-right">
                  {formatAmount(report.by_type.find((row) => row.payment_type_code === code)?.received ?? 0)}
                </td>
              ))}
              <td className="px-3 py-3 text-right">{formatAmount(summary.total_expected)}</td>
              <td className="px-3 py-3 text-right">{formatAmount(summary.total_received)}</td>
              <td className="px-3 py-3 text-right">{formatAmount(summary.total_remaining)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function ReportCountryRows({
  country,
  codes,
  report,
  expanded,
  onToggle,
}: {
  country: ReportCountryBreakdown;
  codes: string[];
  report: FinancialReport;
  expanded: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <>
      <tr
        className={clsx('cursor-pointer hover:bg-orange-50', expanded && 'bg-orange-50/60')}
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <th scope="row" className="px-3 py-3 text-left font-medium text-slate-900">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onToggle();
            }}
            className="hover:underline"
            aria-label={`Détail de ${country.country_name}`}
          >
            {country.country_name} <span className="text-xs text-slate-500">({country.participants_count})</span>
          </button>
        </th>
        {codes.map((code) => (
          <td key={code} className="px-3 py-3 text-right">
            {formatAmount(countryTypeReceived(country, code))}
          </td>
        ))}
        <td className="px-3 py-3 text-right">{formatAmount(country.total_expected)}</td>
        <td className="px-3 py-3 text-right">{formatAmount(country.total_received)}</td>
        <td className="px-3 py-3 text-right">{formatAmount(country.total_remaining)}</td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={codes.length + 4} className="bg-orange-50/40 px-4 py-3">
            <table className="w-full text-xs">
              <caption className="pb-2 text-left font-semibold text-slate-700">
                Détail par type — {country.country_name}
              </caption>
              <thead className="text-slate-500">
                <tr>
                  <th scope="col" className="py-1 text-left">Type</th>
                  <th scope="col" className="py-1 text-right">Membres</th>
                  <th scope="col" className="py-1 text-right">Attendu</th>
                  <th scope="col" className="py-1 text-right">Reçu</th>
                  <th scope="col" className="py-1 text-right">Reste</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-orange-100">
                {country.by_type.map((row) => (
                  <tr key={row.payment_type_code}>
                    <td className="py-1">{labelFor(report, row.payment_type_code)}</td>
                    <td className="py-1 text-right">{row.members_count}</td>
                    <td className="py-1 text-right">{formatAmount(row.expected)}</td>
                    <td className="py-1 text-right">{formatAmount(row.received)}</td>
                    <td className="py-1 text-right">{formatAmount(row.remaining)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
}

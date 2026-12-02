import { formatPesoShort } from '../../lib/dateRanges';

export default function BranchTable({ rows }) {
  return (
    <section aria-labelledby="branches-heading" className="rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <h2 id="branches-heading" className="text-lg font-semibold text-ink-900">Branches side by side</h2>

      <table className="mt-3 w-full text-left text-[15px]">
        <thead className="text-sm text-ink-500">
          <tr className="border-b border-ink-200">
            <th scope="col" className="py-2 pr-3 font-medium">Branch</th>
            <th scope="col" className="py-2 px-3 text-right font-medium">Collected</th>
            <th scope="col" className="py-2 px-3 text-right font-medium">Orders</th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">Unpaid</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" className="py-3 pr-3 font-semibold text-ink-900">{row.name}</th>
              <td className="figure py-3 px-3 text-right text-ink-900">{formatPesoShort(row.collected)}</td>
              <td className="figure py-3 px-3 text-right text-ink-900">{row.orders}</td>
              <td className={`figure py-3 pl-3 text-right ${row.unpaidAmount > 0 ? 'text-red-700' : 'text-ink-500'}`}>
                {formatPesoShort(row.unpaidAmount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

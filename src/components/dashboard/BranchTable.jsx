import { formatPesoShort } from '../../lib/dateRanges';

export default function BranchTable({ rows }) {
  return (
    <section aria-labelledby="branches-heading" className="rounded-card border border-line bg-surface p-5 sm:p-6">
      <h2 id="branches-heading" className="text-lg font-semibold text-uling">Branches side by side</h2>

      <table className="mt-3 w-full text-left text-sm">
        <thead className="text-sm text-muted">
          <tr className="border-b border-line">
            <th scope="col" className="py-2 pr-3 font-medium">Branch</th>
            <th scope="col" className="py-2 px-3 text-right font-medium">Collected</th>
            <th scope="col" className="py-2 px-3 text-right font-medium">Orders</th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">Unpaid</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" className="py-3 pr-3 font-semibold text-uling">{row.name}</th>
              <td className="num py-3 px-3 text-right text-uling">{formatPesoShort(row.collected)}</td>
              <td className="num py-3 px-3 text-right text-uling">{row.orders}</td>
              <td className={`num py-3 pl-3 text-right ${row.unpaidAmount > 0 ? 'text-danger' : 'text-muted'}`}>
                {formatPesoShort(row.unpaidAmount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

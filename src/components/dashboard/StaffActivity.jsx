import { formatPesoShort } from '../../lib/dateRanges';

// Who took orders and who recorded payments: the counter's accountability at a glance.
export default function StaffActivity({ rows }) {
  return (
    <section aria-labelledby="staff-heading" className="rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <h2 id="staff-heading" className="text-lg font-semibold text-ink-900">Staff at the counter</h2>
      <p className="mt-0.5 text-[15px] text-ink-500">Orders each person took and money they recorded</p>

      {rows.length === 0 ? (
        <p className="py-10 text-center text-[15px] text-ink-500">No one has recorded anything in this period yet.</p>
      ) : (
        <table className="mt-3 w-full text-left text-[15px]">
          <thead className="text-sm text-ink-500">
            <tr className="border-b border-ink-200">
              <th scope="col" className="py-2 pr-3 font-medium">Name</th>
              <th scope="col" className="py-2 px-3 text-right font-medium">Orders</th>
              <th scope="col" className="py-2 px-3 text-right font-medium">Voided</th>
              <th scope="col" className="py-2 pl-3 text-right font-medium">Collected</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className="max-w-[9rem] truncate py-3 pr-3 font-semibold text-ink-900">{row.name}</th>
                <td className="figure py-3 px-3 text-right text-ink-900">{row.orders}</td>
                <td className={`figure py-3 px-3 text-right ${row.voided > 0 ? 'font-semibold text-red-700' : 'text-ink-400'}`}>{row.voided}</td>
                <td className="figure py-3 pl-3 text-right font-semibold text-ink-900">{formatPesoShort(row.collected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

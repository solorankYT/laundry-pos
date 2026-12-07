import { formatPesoShort } from '../../lib/dateRanges';

// Who took orders and who recorded payments: the counter's accountability at a glance.
export default function StaffActivity({ rows }) {
  return (
    <section aria-labelledby="staff-heading" className="rounded-card border border-line bg-surface p-5 sm:p-6">
      <h2 id="staff-heading" className="text-lg font-semibold text-uling">Staff at the counter</h2>
      <p className="mt-0.5 text-sm text-muted">Orders each person took and money they recorded</p>

      {rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">No one has recorded anything in this period yet.</p>
      ) : (
        <table className="mt-3 w-full text-left text-sm">
          <thead className="text-sm text-muted">
            <tr className="border-b border-line">
              <th scope="col" className="py-2 pr-3 font-medium">Name</th>
              <th scope="col" className="py-2 px-3 text-right font-medium">Orders</th>
              <th scope="col" className="py-2 px-3 text-right font-medium">Voided</th>
              <th scope="col" className="py-2 pl-3 text-right font-medium">Collected</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className="max-w-[9rem] truncate py-3 pr-3 font-semibold text-uling">{row.name}</th>
                <td className="num py-3 px-3 text-right text-uling">{row.orders}</td>
                <td className={`num py-3 px-3 text-right ${row.voided > 0 ? 'font-semibold text-danger' : 'text-muted'}`}>{row.voided}</td>
                <td className="num py-3 pl-3 text-right font-semibold text-uling">{formatPesoShort(row.collected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

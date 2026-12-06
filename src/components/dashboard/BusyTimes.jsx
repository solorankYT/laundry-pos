import { WEEKDAYS } from '../../lib/dashboardData';

const HOURS = Array.from({ length: 16 }, (_, index) => index + 6);
const hourLabel = (hour) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
// One hue, light to dark: more orders, darker cell.
const LEVELS = ['bg-ink-100', 'bg-bluing-100', 'bg-bluing-300', 'bg-bluing-500', 'bg-bluing-700'];

// When customers drop off laundry: weekday by hour, to plan staff and opening hours.
export default function BusyTimes({ grid }) {
  const max = Math.max(0, ...grid.flat());
  let peak = null;
  grid.forEach((row, day) => row.forEach((count, slot) => {
    if (count === max && max > 0 && !peak) peak = { day, hour: HOURS[slot] };
  }));
  const level = (count) => (count === 0 ? 0 : Math.min(4, Math.ceil((count / max) * 4)));

  return (
    <section aria-labelledby="busy-heading" className="rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="busy-heading" className="text-lg font-semibold text-ink-900">Busiest times</h2>
        {peak && (
          <p className="text-[15px] text-ink-600">
            Peak: <span className="font-semibold text-ink-900">{WEEKDAYS[peak.day]} {hourLabel(peak.hour)}–{hourLabel(peak.hour + 1)}</span>
          </p>
        )}
      </div>
      <p className="mt-0.5 text-[15px] text-ink-500">Orders received by day and hour</p>

      {max === 0 ? (
        <p className="py-10 text-center text-[15px] text-ink-500">No orders in this period yet.</p>
      ) : (
        <>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[26rem] table-fixed border-separate" style={{ borderSpacing: 3 }}>
              <thead>
                <tr>
                  <th scope="col" className="w-9"><span className="sr-only">Day</span></th>
                  {HOURS.map((hour) => (
                    <th key={hour} scope="col" className="text-center text-[10px] font-medium text-ink-400">
                      {hour % 3 === 0 ? hourLabel(hour) : <span className="sr-only">{hourLabel(hour)}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.map((row, day) => (
                  <tr key={WEEKDAYS[day]}>
                    <th scope="row" className="pr-1 text-left text-xs font-medium text-ink-500">{WEEKDAYS[day]}</th>
                    {row.map((count, slot) => (
                      <td
                        key={HOURS[slot]}
                        title={`${WEEKDAYS[day]} ${hourLabel(HOURS[slot])}: ${count} ${count === 1 ? 'order' : 'orders'}`}
                        className={`h-6 rounded-[4px] ${LEVELS[level(count)]}`}
                      >
                        <span className="sr-only">{count}</span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center gap-1.5 text-xs text-ink-500" aria-hidden="true">
            Fewer
            {LEVELS.map((className) => <span key={className} className={`h-3 w-3 rounded-[3px] ${className}`} />)}
            More
          </div>
        </>
      )}
    </section>
  );
}

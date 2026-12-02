import { formatPesoShort } from '../../lib/dateRanges';

const dayName = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: 'short' });
const dayDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric' });

function pointLabel(point, byHour, dense, showMonth = false) {
  if (byHour) {
    const hour = point.key % 12 || 12;
    return `${hour}${point.key < 12 ? 'am' : 'pm'}`;
  }
  const date = new Date(`${point.key}T00:00:00Z`);
  if (!dense) return dayName.format(date);
  // Name the month on the first label and when the month changes.
  return showMonth ? dayDate.format(date) : String(date.getUTCDate());
}

function longLabel(point, byHour) {
  if (byHour) return `${pointLabel(point, true)} to ${pointLabel({ key: point.key + 1 }, true)}`;
  const date = new Date(`${point.key}T00:00:00Z`);
  return `${dayName.format(date)}, ${dayDate.format(date)}`;
}

function shortAmount(amount) {
  if (amount >= 1000) return `₱${(amount / 1000).toFixed(amount >= 10000 ? 0 : 1)}k`;
  return `₱${Math.round(amount)}`;
}

export default function SalesChart({ series, methods }) {
  const { points, byHour } = series;
  const max = Math.max(...points.map((point) => point.amount), 0);
  const dense = points.length > 16;
  const showValues = points.length <= 8;
  const best = max > 0 ? points.find((point) => point.amount === max) : null;
  const latestIndex = byHour ? -1 : points.length - 1;

  return (
    <section aria-labelledby="sales-chart-heading" className="flex flex-col rounded-2xl border border-ink-200 bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="sales-chart-heading" className="text-lg font-semibold text-ink-900">
          {byHour ? 'Money collected by hour' : 'Money collected each day'}
        </h2>
        {methods.length > 0 && (
          <p className="text-[15px] text-ink-600">
            {methods.map(({ label, amount }, index) => (
              <span key={label}>
                {index > 0 && (index === methods.length - 1 ? ' and ' : ', ')}
                {label} <span className="figure font-semibold text-ink-900">{formatPesoShort(amount)}</span>
              </span>
            ))}
          </p>
        )}
      </div>

      {max === 0 ? (
        <p className="flex flex-1 items-center justify-center py-16 text-[15px] text-ink-500">
          No payments recorded in this period yet.
        </p>
      ) : (
        <>
          <div className="mt-6 flex h-56 items-end gap-1 border-b border-ink-200 sm:gap-2" aria-hidden="true">
            {points.map((point, index) => (
              <div key={point.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={`${longLabel(point, byHour)}: ${formatPesoShort(point.amount)}`}>
                {showValues && point.amount > 0 && (
                  <span className="figure mb-1 text-xs font-semibold text-ink-700">{shortAmount(point.amount)}</span>
                )}
                <div
                  className={`w-full max-w-14 rounded-t-md ${index === latestIndex ? 'bg-bluing-600' : 'bg-bluing-200'}`}
                  style={{ height: `${Math.max((point.amount / max) * 100, point.amount > 0 ? 2 : 0)}%` }}
                />
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-1 sm:gap-2" aria-hidden="true">
            {points.map((point, index) => (
              <span key={point.key} className="flex min-w-0 flex-1 justify-center overflow-visible whitespace-nowrap text-xs text-ink-500">
                {(!dense && (!byHour || index % 2 === 0)) || (dense && index % 5 === 0)
                  ? pointLabel(point, byHour, dense, dense && (index === 0 || String(points[index - 5].key).slice(0, 7) !== String(point.key).slice(0, 7)))
                  : ''}
              </span>
            ))}
          </div>
          {best && (
            <p className="mt-4 text-[15px] text-ink-600">
              Best {byHour ? 'hour' : 'day'}: <span className="font-semibold text-ink-900">{longLabel(best, byHour)}</span>,{' '}
              <span className="figure font-semibold text-ink-900">{formatPesoShort(best.amount)}</span>
            </p>
          )}

          <table className="sr-only">
            <caption>{byHour ? 'Money collected by hour' : 'Money collected each day'}</caption>
            <thead><tr><th scope="col">{byHour ? 'Hour' : 'Day'}</th><th scope="col">Collected</th></tr></thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.key}><td>{longLabel(point, byHour)}</td><td>{formatPesoShort(point.amount)}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

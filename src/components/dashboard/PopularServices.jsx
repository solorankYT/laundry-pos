import { getServiceStats } from '../../lib/dashboardData';
import { formatPeso } from '../../lib/dateRanges';

export default function PopularServices({ orders }) {
  const stats = getServiceStats(orders).slice(0, 6);
  const maxRevenue = Math.max(...stats.map((s) => s.revenue), 1);

  return (
    <div className="bg-surface border border-line rounded-lg p-4">
      <h3 className="text-sm font-semibold text-uling mb-3">Popular Services</h3>

      {stats.length === 0 ? (
        <p className="text-sm text-muted">Not enough data yet</p>
      ) : (
        <div className="space-y-3">
          {stats.map((s) => (
            <div key={s.name}>
              <div className="flex items-baseline justify-between mb-1">
                <span className="text-sm text-uling">{s.name}</span>
                <span className="text-xs text-muted">
                  {s.orders} orders \u00B7 {formatPeso(s.revenue)}
                </span>
              </div>
              <div className="h-1.5 bg-puti rounded-full overflow-hidden">
                <div className="h-full bg-tina rounded-full" style={{ width: `${(s.revenue / maxRevenue) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

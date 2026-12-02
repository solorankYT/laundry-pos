import { getAddonStats } from '../../lib/dashboardData';
import { formatPeso } from '../../lib/dateRanges';

export default function AddonPerformance({ orders }) {
  const stats = getAddonStats(orders);
  const totalRevenue = stats.reduce((s, a) => s + a.revenue, 0);

  if (stats.length === 0) return null;

  return (
    <div className="bg-surface border border-ink-200 rounded-lg p-4">
      <div className="flex items-baseline justify-between mb-3">
        <h3 className="text-sm font-semibold text-ink-800">Popular Add-ons</h3>
        <span className="text-xs text-ink-500">{formatPeso(totalRevenue)} total</span>
      </div>
      <div className="space-y-2">
        {stats.map((a) => (
          <div key={a.name} className="flex items-center justify-between text-sm">
            <span className="text-ink-600">{a.name}</span>
            <span className="text-ink-800 font-medium">{a.sold} sold</span>
          </div>
        ))}
      </div>
    </div>
  );
}

import { FiPackage, FiAlertCircle, FiClock, FiXCircle } from 'react-icons/fi';
import { getNeedsAttention } from '../../lib/dashboardData';

const ICONS = { ready: FiPackage, unpaid: FiAlertCircle, delayed: FiClock, cancelled: FiXCircle };
const STYLES = {
  positive: { icon: 'text-success bg-success-bg', },
  urgent: { icon: 'text-danger bg-danger-bg' },
  warning: { icon: 'text-warning bg-warning-bg' },
  neutral: { icon: 'text-muted bg-puti' },
};

export default function NeedsAttention({ orders, onSelect }) {
  const items = getNeedsAttention(orders);

  return (
    <div className="bg-surface border border-line rounded-lg p-4">
      <h3 className="text-sm font-semibold text-uling mb-3">Needs Attention</h3>

      {items.length === 0 ? (
        <p className="text-sm text-muted">Nothing needs your attention right now.</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            const Icon = ICONS[item.key];
            const style = STYLES[item.severity];
            return (
              <button
                key={item.key}
                onClick={() => onSelect?.(item.key)}
                className="w-full flex items-center gap-3 text-left px-2.5 py-2 rounded-md hover:bg-puti"
              >
                <span className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${style.icon}`}>
                  <Icon size={15} />
                </span>
                <span className="min-w-0">
                  <p className="text-sm font-medium text-uling truncate">{item.title}</p>
                  <p className="text-xs text-muted truncate">{item.subtitle}</p>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const STATUS = {
  pending: {
    label: 'Pending',
    color: 'bg-amber-400',
    text: 'text-amber-600',
  },
  done: {
    label: 'Ready',
    color: 'bg-green-500',
    text: 'text-green-600',
  },
  released: {
    label: 'Released',
    color: 'bg-ink-400',
    text: 'text-ink-500',
  },
};

export default function OrderStatusSummary({
  pendingCount,
  readyCount,
  releasedCount,
  onSelect,
}) {
  const statuses = [
    {
      key: 'pending',
      count: pendingCount,
    },
    {
      key: 'done',
      count: readyCount,
    },
    {
      key: 'released',
      count: releasedCount,
    },
  ];

  return (
    <section>
      <div className="grid grid-cols-3 gap-3">

        {statuses.map(({ key, count }) => {
          const status = STATUS[key];

          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect?.(key)}
              className="
                bg-surface
                border border-ink-200
                rounded-xl
                p-4
                text-left
                transition-colors
                hover:border-ink-300
                active:bg-ink-50
              "
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${status.color}`}
                />

                <span className="text-sm text-ink-500">
                  {status.label}
                </span>
              </div>

              <p
                className={`mt-2 text-2xl font-semibold tabular-nums ${status.text}`}
              >
                {count}
              </p>

              <p className="mt-0.5 text-xs text-ink-500">
                orders
              </p>
            </button>
          );
        })}

      </div>
    </section>
  );
}
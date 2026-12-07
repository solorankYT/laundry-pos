const STATUS = {
  pending: {
    label: 'Pending',
    color: 'bg-warning',
    text: 'text-warning',
  },
  done: {
    label: 'Ready',
    color: 'bg-success',
    text: 'text-success',
  },
  released: {
    label: 'Released',
    color: 'bg-muted',
    text: 'text-muted',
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
                border border-line
                rounded-xl
                p-4
                text-left
                transition-colors
                hover:border-line
                active:bg-puti
              "
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${status.color}`}
                />

                <span className="text-sm text-muted">
                  {status.label}
                </span>
              </div>

              <p
                className={`mt-2 text-2xl font-semibold tabular-nums ${status.text}`}
              >
                {count}
              </p>

              <p className="mt-0.5 text-xs text-muted">
                orders
              </p>
            </button>
          );
        })}

      </div>
    </section>
  );
}
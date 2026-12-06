import { ChevronLeft, ChevronRight } from 'lucide-react'

// Page numbers to show: the first, the last, and the pages around the current one, with gaps.
function pageList(page, pageCount) {
  const pages = new Set([0, pageCount - 1, page - 1, page, page + 1])
  const sorted = [...pages].filter(value => value >= 0 && value < pageCount).sort((a, b) => a - b)
  const list = []
  for (const value of sorted) {
    if (list.length && value - list.at(-1) > 1) list.push(null)
    list.push(value)
  }
  return list
}

const CELL = 'grid h-11 min-w-11 place-items-center rounded-[10px] px-2 text-[15px] font-semibold transition-colors'

// Previous / numbered pages / Next, sized for fingers on a tablet. page is zero-based.
export default function Pagination({ page, pageSize, total, onChange, label = 'Pages', noun = 'items', className = '' }) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  if (total === 0) return null
  const first = page * pageSize + 1
  const last = Math.min(total, (page + 1) * pageSize)

  return (
    <nav aria-label={label} className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <p className="text-sm text-ink-500">
        <span className="figure font-semibold text-ink-800">{first.toLocaleString()}–{last.toLocaleString()}</span> of{' '}
        <span className="figure font-semibold text-ink-800">{total.toLocaleString()}</span> {noun}
      </p>
      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChange(page - 1)}
            disabled={page === 0}
            aria-label="Previous page"
            className={`${CELL} text-ink-700 hover:bg-ink-100 disabled:opacity-30 disabled:hover:bg-transparent`}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          {pageList(page, pageCount).map((value, index) => value === null ? (
            <span key={`gap-${index}`} className="w-6 text-center text-ink-400" aria-hidden="true">…</span>
          ) : (
            <button
              key={value}
              type="button"
              onClick={() => onChange(value)}
              aria-current={value === page ? 'page' : undefined}
              aria-label={`Page ${value + 1}`}
              className={`${CELL} figure ${value === page ? 'bg-ink-900 text-ink-50' : 'text-ink-700 hover:bg-ink-100'}`}
            >
              {value + 1}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onChange(page + 1)}
            disabled={page >= pageCount - 1}
            aria-label="Next page"
            className={`${CELL} text-ink-700 hover:bg-ink-100 disabled:opacity-30 disabled:hover:bg-transparent`}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      )}
    </nav>
  )
}

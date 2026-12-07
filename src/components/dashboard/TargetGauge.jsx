import { Link } from 'react-router-dom'
import { CircleCheck } from 'lucide-react'
import { WaterMark } from '../brand/Logo'
import { formatPesoShort } from '../../lib/dateRanges'

// The water fill on Owner Today: the washer-door mark fills toward the daily sales target
// and the water sits level at the line once the target is reached. Without a target it
// offers a link to set one.
export default function TargetGauge({ sales, target }) {
  if (target == null) {
    return (
      <Link to="/settings" className="inline-flex min-h-12 items-center text-sm font-medium text-tina-ink underline decoration-tina-200 underline-offset-4 hover:decoration-tina-ink">
        Set a daily target
      </Link>
    )
  }
  const level = Math.min(sales / target, 1)
  const reached = sales >= target
  const percent = Math.floor(level * 100)
  return (
    <div className="flex items-center gap-3">
      <WaterMark
        size={64}
        level={level}
        fill
        className="shrink-0 text-tina-ink"
        title={reached ? 'Daily target reached' : `${percent}% of the daily target`}
      />
      <div className="text-sm">
        {reached ? (
          <p className="flex items-center gap-1.5 font-semibold text-success">
            <CircleCheck size={20} aria-hidden="true" />
            Target reached
          </p>
        ) : (
          <p className="font-semibold text-uling"><span className="num">{percent}%</span> of target</p>
        )}
        <p className="num text-muted">{formatPesoShort(target)} a day</p>
      </div>
    </div>
  )
}

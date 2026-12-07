import { CircleCheck, TrendingDown, TrendingUp } from 'lucide-react'
import Pill from '../ui/Pill'
import { peso } from '../orders/orderData'

// How a cash count came out: Balanced (green), Short (red) or Over (amber),
// always with the amount and an icon, never colour alone.
export default function ShiftBalance({ amount, size = 'sm' }) {
  const value = Number(amount)
  if (Math.abs(value) < 0.005) return <Pill tone="success" icon={CircleCheck} size={size}>Balanced</Pill>
  if (value < 0) return <Pill tone="danger" icon={TrendingDown} size={size}>Short <span className="num">{peso(Math.abs(value))}</span></Pill>
  return <Pill tone="warning" icon={TrendingUp} size={size}>Over <span className="num">{peso(value)}</span></Pill>
}

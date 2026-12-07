import { Ban, Banknote, Check, CircleCheck, Clock, Gift, PackageCheck } from 'lucide-react'
import Pill from '../ui/Pill'
import ConfirmModal from '../ui/ConfirmModal'
import { STAGES, STAGE_LABEL, peso } from './orderData'

// The claim number a customer keeps to pick up their laundry.
export function ClaimTag({ code, size = 'md' }) {
  if (!code) return null
  return (
    <span className="claim-tag" data-size={size}>
      <span className="sr-only">Claim number </span>
      {code}
    </span>
  )
}

// Paid is green, Unpaid is red; both always carry an icon and a word.
export function PaymentStatus({ paid, free = false, emphasis = false }) {
  const size = emphasis ? 'md' : 'sm'
  if (free) return <Pill tone="neutral" icon={Gift} size={size}>Free</Pill>
  if (paid) return <Pill tone="success" icon={Check} size={size}>Paid</Pill>
  return <Pill tone="danger" icon={Banknote} size={size}>Unpaid</Pill>
}

const STATUS_STYLE = {
  pending: { tone: 'neutral', icon: Clock },
  done: { tone: 'success', icon: CircleCheck },
  released: { tone: 'neutral', icon: PackageCheck },
  cancelled: { tone: 'danger', icon: Ban },
}

export function OrderStatus({ status }) {
  const style = STATUS_STYLE[status] ?? STATUS_STYLE.released
  return <Pill tone={style.tone} icon={style.icon}>{STAGE_LABEL[status] ?? status}</Pill>
}

// regular: the price before a discount, shown crossed out when it differs.
export function MoneyLine({ total, paid, regular, size = 'md' }) {
  const free = Number(total) === 0
  const discounted = regular != null && Number(regular) > Number(total)
  const was = discounted && (
    <s className="num text-muted" aria-label={`Regular price ${peso(regular)}`}>{peso(regular)}</s>
  )

  if (size === 'sm') {
    return (
      <div className="min-w-0">
        <p className="num text-lg font-semibold leading-tight text-uling">
          {peso(total)}
          {was && <span className="ml-1.5 text-xs font-normal">{was}</span>}
        </p>
        <div className="mt-0.5">
          <PaymentStatus paid={paid} free={free} />
        </div>
      </div>
    )
  }

  const amountClass =
    size === 'lg'
      ? 'text-[40px] leading-[1.05] tracking-[-0.03em] font-semibold'
      : 'text-section'

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className={`num ${amountClass} text-uling`}>
        {peso(total)}
      </span>
      {was && <span className="text-sm">{was}</span>}
      <PaymentStatus paid={paid} free={free} emphasis />
    </div>
  )
}

// The order's path: Pending, then Ready, then Released.
export function StageProgress({ status }) {
  if (status === 'cancelled') return <OrderStatus status={status} />

  const stageIndex = STAGES.indexOf(status)

  return (
    <ol className="flex items-center gap-1.5 text-xs" aria-label="Order progress">
      {STAGES.map((stage, i) => {
        const reached = i <= stageIndex
        return (
          <li key={stage} className="flex items-center gap-1.5" aria-current={i === stageIndex ? 'step' : undefined}>
            {i > 0 && <span className={`h-px w-4 ${reached ? 'bg-uling' : 'bg-line'}`} aria-hidden="true" />}
            <span
              className={`h-2 w-2 rounded-full ${reached ? 'bg-uling' : 'border border-line bg-surface'}`}
              aria-hidden="true"
            />
            <span className={i === stageIndex ? 'font-semibold text-uling' : reached ? 'text-muted' : 'text-muted'}>
              {STAGE_LABEL[stage]}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export function OrderConfirm({ confirm, onCancel }) {
  if (!confirm) return null

  return (
    <ConfirmModal
      isOpen={true}
      message={confirm.message}
      confirmLabel={confirm.label}
      onConfirm={confirm.action}
      onCancel={onCancel}
    />
  )
}

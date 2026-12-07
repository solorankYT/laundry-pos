import { Banknote, Check, Gift } from 'lucide-react'
import ConfirmModal from '../ui/ConfirmModal'
import { STAGES, STAGE_LABEL, peso } from './orderData'

// The yellow paper tag a customer keeps to claim their laundry.
export function ClaimTag({ code, size = 'md' }) {
  if (!code) return null
  return (
    <span className="claim-tag" data-size={size}>
      <span className="sr-only">Claim number </span>
      {code}
    </span>
  )
}

// Unpaid needs action, so it stands out. Paid is quiet.
export function PaymentStatus({ paid, free = false, emphasis = false }) {
  if (free) {
    return (
      <span className={`inline-flex items-center gap-1 font-medium text-muted ${emphasis ? 'text-sm' : 'text-xs'}`}>
        <Gift size={emphasis ? 15 : 13} aria-hidden="true" />
        Free
      </span>
    )
  }
  if (paid) {
    return (
      <span className={`inline-flex items-center gap-1 font-medium text-muted ${emphasis ? 'text-sm' : 'text-xs'}`}>
        <Check size={emphasis ? 15 : 13} strokeWidth={2.5} aria-hidden="true" />
        Paid
      </span>
    )
  }
  return (
    <span
      className={`
        inline-flex items-center gap-1 rounded-full bg-danger-bg font-semibold text-danger
        ${emphasis ? 'px-2.5 py-0.5 text-sm' : 'px-2 py-0.5 text-xs'}
      `}
    >
      <Banknote size={emphasis ? 15 : 13} aria-hidden="true" />
      Unpaid
    </span>
  )
}

const STATUS_STYLE = {
  pending: { dot: 'bg-warning', text: 'text-warning', bg: 'bg-warning-bg' },
  done: { dot: 'bg-success', text: 'text-success', bg: 'bg-success-bg' },
  released: { dot: 'bg-muted', text: 'text-muted', bg: 'bg-puti' },
  cancelled: { dot: 'bg-muted', text: 'text-muted line-through decoration-muted', bg: 'bg-puti' },
}

export function OrderStatus({ status }) {
  const style = STATUS_STYLE[status] ?? STATUS_STYLE.released
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${style.bg} ${style.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      {STAGE_LABEL[status] ?? status}
    </span>
  )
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
      ? 'text-[34px] leading-none font-semibold'
      : 'text-[22px] leading-tight font-semibold'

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

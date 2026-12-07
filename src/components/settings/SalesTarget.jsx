import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { formatPeso } from '../../lib/dateRanges'
import { button } from '../orders/buttons'
import { WaterMark } from '../brand/Logo'
import Notice from '../ui/Notice'
import Skeleton from '../ui/Skeleton'
import { saveError } from './forms'

// The shop's daily sales target. Owner Today fills the washer-door mark with water as
// the day's sales come in, up to the level line when the target is reached.
export default function SalesTarget() {
  const [target, setTarget] = useState(undefined)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  useEffect(() => {
    let active = true
    supabase.from('shops').select('daily_sales_target').maybeSingle().then(({ data, error: loadError }) => {
      if (!active) return
      if (loadError) { setError('The target could not be loaded. Check the connection and reload.'); setTarget(null); return }
      const value = data?.daily_sales_target == null ? null : Number(data.daily_sales_target)
      setTarget(value)
      setText(value == null ? '' : String(value))
    })
    return () => { active = false }
  }, [])

  async function save(next) {
    setError('')
    setSaved('')
    let value = null
    if (next !== null) {
      const cleaned = String(next).replace(/[,\s₱]/g, '')
      value = Number(cleaned)
      if (!/^\d+(\.\d{1,2})?$/.test(cleaned) || value <= 0 || value >= 1e10) {
        return setError('Enter a target above zero, in pesos and centavos.')
      }
    }
    setBusy(true)
    const { error: saveFailure } = await supabase.rpc('save_daily_sales_target', { p_target: value })
    setBusy(false)
    if (saveFailure) return setError(saveError(saveFailure))
    setTarget(value)
    setText(value == null ? '' : String(value))
    setSaved(value == null ? 'Target removed' : 'Target saved')
  }

  return (
    <section aria-labelledby="target-heading" className="rounded-card border border-line bg-surface p-5">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 id="target-heading" className="text-section text-uling">Daily sales target</h2>
          <p className="mt-0.5 text-sm text-muted">
            For the whole shop. Owner Today fills the Labada mark with water as sales come in.
          </p>
        </div>
        <WaterMark size={48} level={0.6} className="shrink-0 text-tina-200" />
      </div>

      {target === undefined ? (
        <Skeleton className="mt-4 h-14 rounded-control" />
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); save(text) }} className="mt-4">
          <label className="block text-sm font-medium text-uling">
            Target per day
            <span className="mt-1.5 flex h-14 items-center rounded-control border border-line bg-surface focus-within:border-tina-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-tina-ink">
              <span className="pl-3.5 text-base text-muted" aria-hidden="true">₱</span>
              <input
                inputMode="decimal"
                value={text}
                onChange={(event) => { setText(event.target.value); setSaved('') }}
                placeholder="For example: 5000"
                className="num h-full w-full bg-transparent px-2 text-base text-uling outline-none placeholder:text-muted"
              />
            </span>
          </label>
          {target != null && !saved && (
            <p className="mt-2 text-sm text-muted">Now <span className="num">{formatPeso(target)}</span> a day.</p>
          )}
          {saved && <Notice tone="success" className="mt-3">{saved}</Notice>}
          {error && <Notice tone="danger" className="mt-3">{error}</Notice>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !text.trim()} className={button('primary')}>
              {busy ? 'Saving…' : 'Save target'}
            </button>
            {target != null && (
              <button type="button" disabled={busy} onClick={() => save(null)} className={button('quiet')}>
                Remove target
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}

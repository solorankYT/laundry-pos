import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { button } from '../orders/buttons'
import { claimStubHtml } from '../orders/claimStub'
import Notice from '../ui/Notice'
import Skeleton from '../ui/Skeleton'
import { INPUT, saveError } from './forms'

const SAMPLE_ORDER = {
  order_number: 'L-121',
  customer_name: 'Maria Santos',
  customer_phone: '0917 123 4567',
  created_at: new Date().toISOString(),
  pickup_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
  total: 290,
  payment_status: false,
  order_items: [{ service_name: 'Wash, dry & fold', pricing: 'per_kg', quantity: 5, price: 50 }],
  order_addons: [{ addon_name: 'Fabric conditioner', quantity: 1, total: 40 }],
}

// What the claim stub shows besides the shop's name: address, contact number and a note.
export default function ClaimStubSettings() {
  const { shop } = useAuth()
  const [values, setValues] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  useEffect(() => {
    let active = true
    supabase.from('shops').select('stub_address,stub_phone,stub_note').maybeSingle().then(({ data, error: loadError }) => {
      if (!active) return
      if (loadError) setError('The claim stub details could not be loaded. Check the connection and reload.')
      setValues({
        address: data?.stub_address ?? '',
        phone: data?.stub_phone ?? '',
        note: data?.stub_note ?? '',
      })
    })
    return () => { active = false }
  }, [])

  function edit(field, value) {
    setSaved('')
    setValues(current => ({ ...current, [field]: value }))
  }

  async function save(event) {
    event.preventDefault()
    setError('')
    setSaved('')
    setBusy(true)
    const { error: saveFailure } = await supabase.rpc('save_claim_stub_details', {
      p_address: values.address,
      p_phone: values.phone,
      p_note: values.note,
    })
    setBusy(false)
    if (saveFailure) return setError(saveError(saveFailure))
    setSaved('Claim stub saved')
  }

  return (
    <section aria-labelledby="stub-heading" className="rounded-card border border-line bg-surface p-5">
      <h2 id="stub-heading" className="text-section text-uling">Claim stub</h2>
      <p className="mt-0.5 text-sm text-muted">
        Printed when an order is created. The customer brings it back to claim their laundry.
        It is not an official receipt.
      </p>

      {values === undefined ? (
        <Skeleton className="mt-4 h-40 rounded-control" />
      ) : (
        <div className="mt-4 grid gap-5 md:grid-cols-[1fr_auto]">
          <form onSubmit={save} className="space-y-3">
            <label className="block text-sm font-medium text-uling">
              Address
              <input value={values.address} maxLength={160} onChange={e => edit('address', e.target.value)} placeholder="For example: 12 Rizal St., Brgy. San Jose" className={INPUT} />
            </label>
            <label className="block text-sm font-medium text-uling">
              Contact number
              <input value={values.phone} maxLength={40} inputMode="tel" onChange={e => edit('phone', e.target.value)} placeholder="For example: 0917 123 4567" className={INPUT} />
            </label>
            <label className="block text-sm font-medium text-uling">
              Note at the bottom
              <textarea
                value={values.note}
                maxLength={200}
                rows={3}
                onChange={e => edit('note', e.target.value)}
                placeholder="For example: Unclaimed items after 30 days are not our responsibility."
                className={`${INPUT} h-auto py-2.5`}
              />
            </label>
            {saved && <Notice tone="success">{saved}</Notice>}
            {error && <Notice tone="danger">{error}</Notice>}
            <button type="submit" disabled={busy} className={button('primary')}>
              {busy ? 'Saving…' : 'Save claim stub'}
            </button>
          </form>

          <figure className="justify-self-center">
            <iframe
              title="Claim stub preview"
              srcDoc={claimStubHtml(SAMPLE_ORDER, {
                name: shop?.name,
                stub_address: values.address.trim(),
                stub_phone: values.phone.trim(),
                stub_note: values.note.trim(),
              })}
              className="h-[30rem] w-[62mm] rounded-control border border-line bg-white"
            />
            <figcaption className="mt-1.5 text-center text-xs text-muted">Preview, 58 mm paper</figcaption>
          </figure>
        </div>
      )}
    </section>
  )
}

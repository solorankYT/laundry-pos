import { useState } from 'react'
import Sheet from '../settings/Sheet'
import { INPUT, saveError } from '../settings/forms'
import { button } from '../orders/buttons'
import { saveCustomer } from '../../lib/customers'

// Add a customer, or change one's name, number or notes. Calls onSaved with the customer's id.
export default function CustomerSheet({ customer, onClose, onSaved }) {
  const [name, setName] = useState(customer?.name ?? '')
  const [phone, setPhone] = useState(customer?.phone ?? '')
  const [notes, setNotes] = useState(customer?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (!name.trim()) {
      setError('Enter the customer’s name.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const id = await saveCustomer({ id: customer?.id ?? null, name, phone, notes })
      onSaved(id)
    } catch (caught) {
      setError(saveError(caught))
      setBusy(false)
    }
  }

  return (
    <Sheet title={customer ? 'Edit customer' : 'Add customer'} onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-medium text-ink-800">
          Name
          <input
            className={INPUT}
            value={name}
            maxLength={120}
            autoComplete="off"
            autoFocus={!customer}
            onChange={event => setName(event.target.value)}
          />
        </label>
        <label className="block text-sm font-medium text-ink-800">
          Phone <span className="font-normal text-ink-500">(optional, used to find them and send texts)</span>
          <input
            className={INPUT}
            type="tel"
            inputMode="tel"
            value={phone}
            maxLength={40}
            placeholder="0917 123 4567"
            onChange={event => setPhone(event.target.value)}
          />
        </label>
        <label className="block text-sm font-medium text-ink-800">
          Notes <span className="font-normal text-ink-500">(optional)</span>
          <textarea
            className={`${INPUT} h-24 py-2.5`}
            value={notes}
            maxLength={500}
            placeholder="Separate whites, no fabric softener…"
            onChange={event => setNotes(event.target.value)}
          />
        </label>
        {error && <p role="alert" className="rounded-[10px] bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
          <button type="submit" disabled={busy} className={`flex-1 ${button('primary')}`}>
            {busy ? 'Saving…' : customer ? 'Save changes' : 'Add customer'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

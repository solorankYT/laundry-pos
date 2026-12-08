import { useState } from 'react'
import { Bluetooth, Printer } from 'lucide-react'
import { button } from '../orders/buttons'
import { claimStubEscPos } from '../orders/claimStub'
import {
  bluetoothSupported,
  choosePrinter,
  forgetPrinter,
  printBytes,
  savedPrinter,
  setStubPrintMethod,
  stubPrintMethod,
} from '../../lib/bluetoothPrinter'
import { useAuth } from '../../hooks/useAuth'
import Notice from '../ui/Notice'

const TEST_ORDER = {
  order_number: 'TEST',
  customer_name: 'Test print',
  created_at: new Date().toISOString(),
  total: 0,
  order_items: [{ service_name: 'Printer check', pricing: 'per_piece', quantity: 1, price: 0 }],
}

const METHODS = [
  {
    value: 'bluetooth',
    label: 'Bluetooth printer (direct)',
    detail: 'Prints at once to a 58 mm Bluetooth thermal printer. No printer app needed.',
  },
  {
    value: 'browser',
    label: 'Print dialog',
    detail: 'Opens the browser’s print window. For USB, Wi-Fi or computer printers.',
  },
]

// How this device prints claim stubs. Each device keeps its own printer, since only the
// counter's phone or computer is paired with it.
export default function PrinterSettings() {
  const { shop } = useAuth()
  const supported = bluetoothSupported()
  const [method, setMethod] = useState(stubPrintMethod)
  const [printer, setPrinter] = useState(savedPrinter)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  function pick(value) {
    setError('')
    setDone('')
    setMethod(value)
    setStubPrintMethod(value)
  }

  async function connect() {
    setError('')
    setDone('')
    setBusy('connect')
    try {
      const chosen = await choosePrinter()
      if (chosen) {
        setPrinter(chosen)
        pick('bluetooth')
        setDone(`Connected to ${chosen.name}. Print a test stub to check it.`)
      }
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy('')
    }
  }

  async function test() {
    setError('')
    setDone('')
    setBusy('test')
    const failure = await printBytes(claimStubEscPos(TEST_ORDER, { name: shop?.name }))
    setBusy('')
    if (failure) setError(failure)
    else setDone('Test stub sent to the printer.')
  }

  async function forget() {
    setError('')
    setDone('')
    await forgetPrinter()
    setPrinter(null)
    pick('browser')
  }

  return (
    <section aria-labelledby="printer-heading" className="rounded-card border border-line bg-surface p-5">
      <h2 id="printer-heading" className="text-section text-uling">Claim stub printer</h2>
      <p className="mt-0.5 text-sm text-muted">
        How this phone or computer prints claim stubs. Each device remembers its own printer.
      </p>

      <fieldset className="mt-4 space-y-2">
        <legend className="sr-only">Print claim stubs with</legend>
        {METHODS.map(option => (
          <label
            key={option.value}
            className={`flex cursor-pointer items-start gap-3 rounded-control border px-3.5 py-3 ${method === option.value ? 'border-tina-ink bg-tina-50' : 'border-line'}`}
          >
            <input
              type="radio"
              name="stub-print-method"
              value={option.value}
              checked={method === option.value}
              onChange={() => pick(option.value)}
              className="mt-0.5 h-5 w-5 accent-tina-ink"
            />
            <span>
              <span className="block text-sm font-semibold text-uling">{option.label}</span>
              <span className="block text-sm text-muted">{option.detail}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {method === 'bluetooth' && (
        <div className="mt-4 space-y-3">
          {!supported ? (
            <Notice tone="warning">
              This browser cannot reach Bluetooth printers. Open the app in Chrome or Edge on Android,
              Windows, Mac or a Chromebook. iPhone and iPad browsers do not allow it, so use the print dialog there.
            </Notice>
          ) : (
            <>
              <div className="flex items-center gap-2.5 text-sm text-uling">
                <Bluetooth size={18} aria-hidden="true" className="text-muted" />
                {printer ? <span>Printer: <strong>{printer.name}</strong></span> : <span className="text-muted">No printer connected yet</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={connect} disabled={Boolean(busy)} className={button(printer ? 'secondary' : 'primary')}>
                  <Bluetooth size={18} aria-hidden="true" />
                  {busy === 'connect' ? 'Connecting…' : printer ? 'Change printer' : 'Connect printer'}
                </button>
                {printer && (
                  <>
                    <button type="button" onClick={test} disabled={Boolean(busy)} className={button('primary')}>
                      <Printer size={18} aria-hidden="true" />
                      {busy === 'test' ? 'Printing…' : 'Print test stub'}
                    </button>
                    <button type="button" onClick={forget} disabled={Boolean(busy)} className={button('quiet')}>
                      Forget printer
                    </button>
                  </>
                )}
              </div>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
                <li>Turn on the printer and Bluetooth on this device. Allow Location or Nearby devices if Android asks.</li>
                <li>Tap Connect printer and pick it from the list (often named like MTP, PT-210, RPP or BlueTooth Printer).</li>
                <li>Print a test stub. Claim stubs then print straight to it, with no print window.</li>
              </ol>
            </>
          )}
        </div>
      )}

      {done && <Notice tone="success" className="mt-3">{done}</Notice>}
      {error && <Notice tone="danger" className="mt-3">{error}</Notice>}
    </section>
  )
}

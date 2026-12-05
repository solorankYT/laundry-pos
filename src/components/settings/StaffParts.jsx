import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { button } from '../orders/buttons'
import { ROLES } from '../../lib/staff'

// Shared by the shop owner's Staff page and the app admin's tenant page.

export function RolePicker({ value, onChange, disabled }) {
  return (
    <fieldset disabled={disabled} className="space-y-2 disabled:opacity-60">
      <legend className="mb-1.5 text-sm font-medium text-ink-700">Role</legend>
      {ROLES.map(role => (
        <label key={role.value} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${value === role.value ? 'border-bluing-500 bg-bluing-50' : 'border-ink-200'}`}>
          <input type="radio" name="role" checked={value === role.value} onChange={() => onChange(role.value)} className="mt-0.5 h-5 w-5 shrink-0 accent-bluing-600" />
          <span>
            <span className="block text-[15px] font-semibold text-ink-900">{role.label}</span>
            <span className="block text-sm text-ink-600">{role.hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

// Shown once after adding someone or resetting their password.
export function TemporaryPassword({ name, result, onDone }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(result.password)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="space-y-4">
      <p className="text-[15px] text-ink-800">Give {name} these to sign in:</p>
      <dl className="space-y-3 rounded-xl border border-ink-200 bg-ink-50 p-4">
        <div>
          <dt className="text-xs font-semibold text-ink-500">Email</dt>
          <dd className="break-all text-[15px] text-ink-900">{result.email}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-ink-500">Temporary password</dt>
          <dd className="flex items-center justify-between gap-3">
            <span className="font-mono text-2xl font-bold tracking-wide text-ink-900">{result.password}</span>
            <button type="button" onClick={copy} className={button('secondary')}>
              {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </dd>
        </div>
      </dl>
      <p className="text-sm text-ink-600">
        They choose their own password the first time they sign in. Tell them in person or in a private message.
        This password is shown only once.
      </p>
      <button type="button" onClick={onDone} className={`w-full ${button('primary')}`}>Done</button>
    </div>
  )
}

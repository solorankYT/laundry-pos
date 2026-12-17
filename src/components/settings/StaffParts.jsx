import { useState } from 'react'
import { Check, Copy, Trash2 } from 'lucide-react'
import { button } from '../orders/buttons'
import { ROLES, manageStaff } from '../../lib/staff'

// Shared by the shop owner's Staff page and the app admin's tenant page.

export function RolePicker({ value, onChange, disabled }) {
  return (
    <fieldset disabled={disabled} className="space-y-2 disabled:opacity-60">
      <legend className="mb-1.5 text-sm font-medium text-uling">Role</legend>
      {ROLES.map(role => (
        <label key={role.value} className={`flex cursor-pointer items-start gap-3 rounded-control border p-3 ${value === role.value ? 'border-tina-ink bg-tina-50' : 'border-line'}`}>
          <input type="radio" name="role" checked={value === role.value} onChange={() => onChange(role.value)} className="mt-0.5 h-5 w-5 shrink-0 accent-tina-ink" />
          <span>
            <span className="block text-sm font-semibold text-uling">{role.label}</span>
            <span className="block text-sm text-muted">{role.hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

// Which branch a staff member works at. Shown only for Staff (not Owners) in a shop with more
// than one open branch; with one branch they get it without asking. Big buttons, not a dropdown.
export function BranchChoice({ role, value, onChange, branches }) {
  const open = branches.filter(branch => branch.active !== false)
  if (role !== 'employee' || open.length < 2) return null
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-medium text-uling">Which branch do they work at?</legend>
      <div className="grid grid-cols-2 gap-2">
        {open.map(branch => (
          <button
            key={branch.id}
            type="button"
            aria-pressed={value === branch.id}
            onClick={() => onChange(branch.id)}
            className={`min-h-12 rounded-control border px-3 text-left text-base ${value === branch.id ? 'border-tina-ink bg-tina-50 font-semibold text-tina-ink' : 'border-line bg-surface text-uling hover:bg-puti'}`}
          >
            {branch.name}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted">They only see this branch’s orders and cash drawer.</p>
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
      <p className="text-sm text-uling">Give {name} these to sign in:</p>
      <dl className="space-y-3 rounded-control border border-line bg-puti p-4">
        <div>
          <dt className="text-xs font-semibold text-muted">Email</dt>
          <dd className="break-all text-sm text-uling">{result.email}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-muted">Temporary password</dt>
          <dd className="flex items-center justify-between gap-3">
            <span className="font-mono text-title tracking-wide text-uling">{result.password}</span>
            <button type="button" onClick={copy} className={button('secondary')}>
              {copied ? <Check size={20} aria-hidden="true" /> : <Copy size={20} aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </dd>
        </div>
      </dl>
      <p className="text-sm text-muted">
        They choose their own password the first time they sign in. Tell them in person or in a private message.
        This password is shown only once.
      </p>
      <button type="button" onClick={onDone} className={`w-full ${button('primary')}`}>Done</button>
    </div>
  )
}

// Deletes a staff account that was never used, for example one added with the wrong email.
// action: 'delete' (owner) or 'tenant-delete-staff' (app admin). The server refuses an account
// with orders, payments or cash, and says to turn it off instead.
export function DeleteStaffAccount({ person, action, onDeleted }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setBusy(true)
    setError('')
    const { error: failure } = await manageStaff({ action, userId: person.user_id })
    setBusy(false)
    if (failure) {
      setConfirming(false)
      return setError(failure)
    }
    onDeleted()
  }

  return (
    <div className="mt-5 border-t border-line pt-4">
      <h3 className="text-sm font-semibold text-uling">Added by mistake?</h3>
      {confirming ? (
        <div className="mt-2 space-y-3">
          <p className="text-sm text-danger">Delete {person.display_name}’s account for good? Their email can then be added again.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={`flex-1 ${button('secondary')}`}>Keep</button>
            <button type="button" onClick={remove} disabled={busy} className={`flex-1 ${button('danger')}`}>
              {busy ? 'Deleting…' : 'Delete account'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted">Delete an account that was never used. Someone who took orders or handled cash stays on those records: turn them off instead.</p>
          <button type="button" onClick={() => setConfirming(true)} className={`mt-3 w-full ${button('danger')}`}>
            <Trash2 size={20} aria-hidden="true" />
            Delete account
          </button>
        </>
      )}
      {error && <p role="alert" className="mt-2 rounded-control bg-danger-bg p-2.5 text-sm text-danger">{error}</p>}
    </div>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronRight, Copy, UserPlus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { button } from '../components/orders/buttons'
import Sheet from '../components/settings/Sheet'
import { INPUT, saveError } from '../components/settings/forms'
import { ROLES, manageStaff, roleLabel } from '../lib/staff'

const lastSeen = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' })

// Owners add staff, change names, roles and access, and hand out temporary passwords.
export default function Staff() {
  const [people, setPeople] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [version, setVersion] = useState(0)
  const [editing, setEditing] = useState(null) // a person, or 'new'
  const reload = useCallback(() => setVersion(value => value + 1), [])

  useEffect(() => {
    let active = true
    supabase.rpc('staff_list').then(({ data, error }) => {
      if (!active) return
      if (error) setLoadError('Staff could not be loaded. Check the connection and try again.')
      else { setLoadError(''); setPeople(data) }
    })
    return () => { active = false }
  }, [version])

  const close = useCallback(() => setEditing(null), [])

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-ink-900">Staff</h1>
          <p className="mt-1 text-base text-ink-600">Everyone who can sign in to your shop.</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={button('primary')}>
          <UserPlus size={17} aria-hidden="true" />
          Add staff
        </button>
      </header>

      {loadError ? (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {loadError}{' '}
          <button type="button" onClick={reload} className="font-semibold underline">Retry</button>
        </p>
      ) : !people ? (
        <p role="status" className="text-sm text-ink-600">Loading staff…</p>
      ) : (
        <ul className="divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200 bg-surface">
          {people.map(person => (
            <li key={person.user_id}>
              <button
                type="button"
                onClick={() => setEditing(person)}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-ink-50 sm:px-5"
              >
                <span
                  aria-hidden="true"
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold ${person.active ? 'bg-ink-100 text-ink-700' : 'bg-ink-50 text-ink-400'}`}
                >
                  {(person.display_name.trim()[0] || '?').toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[15px] font-semibold ${person.active ? 'text-ink-900' : 'text-ink-500'}`}>
                    {person.display_name}{person.is_me && <span className="font-normal text-ink-500"> (you)</span>}
                  </span>
                  <span className="block truncate text-sm text-ink-500">{person.email}</span>
                  <PersonStatus person={person} />
                </span>
                <span className="shrink-0 text-sm font-medium text-ink-700">{roleLabel(person.role)}</span>
                <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink-400" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing === 'new' && <AddStaff onClose={close} onAdded={reload} />}
      {editing && editing !== 'new' && <EditStaff key={editing.user_id} person={editing} onClose={close} onSaved={reload} />}
    </div>
  )
}

function PersonStatus({ person }) {
  if (!person.active) {
    return <span className="mt-1 inline-block rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-500">Turned off</span>
  }
  if (person.must_change_password) {
    return <span className="mt-0.5 block text-xs text-amber-800">Still using a temporary password</span>
  }
  if (person.last_sign_in_at) {
    return <span className="mt-0.5 block text-xs text-ink-500">Last signed in {lastSeen.format(new Date(person.last_sign_in_at))}</span>
  }
  return null
}

function RolePicker({ value, onChange, disabled }) {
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
function TemporaryPassword({ name, result, onDone }) {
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

function AddStaff({ onClose, onAdded }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('employee')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter their name.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email address.')
    setBusy(true)
    setError('')
    const { data, error: failure } = await manageStaff({ action: 'add', name: name.trim(), email: email.trim(), role })
    setBusy(false)
    if (failure) return setError(failure)
    setResult(data)
    onAdded()
  }

  if (result) {
    return (
      <Sheet title="Staff added" onClose={onClose}>
        <TemporaryPassword name={name.trim()} result={result} onDone={onClose} />
      </Sheet>
    )
  }

  return (
    <Sheet title="Add staff" onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block text-sm font-medium text-ink-700">
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={100} autoComplete="off" placeholder="Ate Joy" className={INPUT} />
          <span className="mt-1 block text-xs font-normal text-ink-500">Shown on orders they take.</span>
        </label>
        <label className="block text-sm font-medium text-ink-700">
          Email
          <input type="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="joy@gmail.com" className={INPUT} />
          <span className="mt-1 block text-xs font-normal text-ink-500">They sign in with this. Nothing is sent to it.</span>
        </label>
        <RolePicker value={role} onChange={setRole} />
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>
          {busy ? 'Adding…' : 'Add and get a temporary password'}
        </button>
      </form>
    </Sheet>
  )
}

function EditStaff({ person, onClose, onSaved }) {
  const [name, setName] = useState(person.display_name)
  const [role, setRole] = useState(person.role)
  const [active, setActive] = useState(person.active)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const [result, setResult] = useState(null)
  const changed = name.trim() !== person.display_name || role !== person.role || active !== person.active

  async function save(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter their name.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('save_staff', {
      p_user_id: person.user_id, p_display_name: name.trim(), p_role: role, p_active: active,
    })
    setBusy(false)
    if (failure) return setError(saveError(failure))
    onSaved()
    onClose()
  }

  async function reset() {
    setBusy(true)
    setError('')
    const { data, error: failure } = await manageStaff({ action: 'reset', userId: person.user_id })
    setBusy(false)
    setConfirmReset(false)
    if (failure) return setError(failure)
    setResult(data)
    onSaved()
  }

  if (result) {
    return (
      <Sheet title="New temporary password" onClose={onClose}>
        <TemporaryPassword name={person.display_name} result={result} onDone={onClose} />
      </Sheet>
    )
  }

  return (
    <Sheet title={person.is_me ? 'Your details' : person.display_name} onClose={onClose} busy={busy}>
      <form onSubmit={save} className="space-y-4" noValidate>
        <p className="break-all text-sm text-ink-600">{person.email}</p>
        <label className="block text-sm font-medium text-ink-700">
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={100} autoComplete="off" className={INPUT} />
        </label>
        <RolePicker value={role} onChange={setRole} disabled={person.is_me} />
        <button
          type="button"
          role="switch"
          aria-checked={active}
          onClick={() => setActive(value => !value)}
          disabled={person.is_me}
          className="flex w-full items-center justify-between gap-4 rounded-xl border border-ink-200 p-3 text-left disabled:opacity-60"
        >
          <span>
            <span className="block text-[15px] font-semibold text-ink-900">Can sign in</span>
            <span className="block text-sm text-ink-600">
              {active ? 'Turn off when someone leaves. Their name stays on past orders.' : 'Turned off: they cannot see or change anything.'}
            </span>
          </span>
          <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${active ? 'bg-bluing-600' : 'bg-ink-300'}`} aria-hidden="true">
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${active ? 'translate-x-[1.375rem]' : 'translate-x-0.5'}`} />
          </span>
        </button>
        {person.is_me && (
          <p className="text-sm text-ink-600">You can’t change your own role or access, so the shop always has an owner who can sign in.</p>
        )}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy || !changed} className={`w-full ${button('primary')}`}>
          {busy && !confirmReset ? 'Saving…' : 'Save'}
        </button>
      </form>

      {!person.is_me && person.active && (
        <div className="mt-5 border-t border-ink-100 pt-4">
          <h3 className="text-[15px] font-semibold text-ink-900">Forgot their password?</h3>
          {confirmReset ? (
            <div className="mt-2 space-y-3">
              <p className="text-sm text-ink-700">Their current password stops working right away. Continue?</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmReset(false)} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
                <button type="button" onClick={reset} disabled={busy} className={`flex-1 ${button('primary')}`}>
                  {busy ? 'Resetting…' : 'Yes, reset'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="mt-1 text-sm text-ink-600">Give them a new temporary password. They choose their own at next sign-in.</p>
              <button type="button" onClick={() => setConfirmReset(true)} className={`mt-3 w-full ${button('secondary')}`}>
                Give a new temporary password
              </button>
            </>
          )}
        </div>
      )}
      {person.is_me && (
        <p className="mt-5 border-t border-ink-100 pt-4 text-sm text-ink-600">To change your own password, use Change password in the menu.</p>
      )}
    </Sheet>
  )
}

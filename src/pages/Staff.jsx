import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, UserPlus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { button } from '../components/orders/buttons'
import Sheet from '../components/settings/Sheet'
import { INPUT, saveError } from '../components/settings/forms'
import { manageStaff, needsBranch, roleLabel } from '../lib/staff'
import { BranchChoice, DeleteStaffAccount, RolePicker, TemporaryPassword } from '../components/settings/StaffParts'
import Skeleton from '../components/ui/Skeleton'

const lastSeen = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' })

// Owners add staff, change names, roles and access, and hand out temporary passwords.
export default function Staff() {
  const [people, setPeople] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [version, setVersion] = useState(0)
  const [editing, setEditing] = useState(null) // a person, or 'new'
  const [branches, setBranches] = useState([])
  const reload = useCallback(() => setVersion(value => value + 1), [])

  useEffect(() => {
    supabase.from('branches').select('id,name,active').eq('active', true).order('name')
      .then(({ data }) => setBranches(data ?? []))
  }, [])
  const multiBranch = branches.length > 1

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
          <h1 className="text-title text-uling">Staff</h1>
          <p className="mt-1 text-base text-muted">Everyone who can sign in to your shop.</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={button('primary')}>
          <UserPlus size={20} aria-hidden="true" />
          Add staff
        </button>
      </header>

      {loadError ? (
        <p role="alert" className="rounded-control bg-danger-bg px-4 py-3 text-sm text-danger">
          {loadError}{' '}
          <button type="button" onClick={reload} className="inline-flex min-h-12 items-center font-semibold underline underline-offset-4">Try again</button>
        </p>
      ) : !people ? (
        <div role="status" aria-label="Loading staff" className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {people.map(person => (
            <li key={person.user_id}>
              <button
                type="button"
                onClick={() => setEditing(person)}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-puti sm:px-5"
              >
                <span
                  aria-hidden="true"
                  className={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-sm font-semibold ${person.active ? 'bg-puti text-uling' : 'bg-puti text-muted'}`}
                >
                  {(person.display_name.trim()[0] || '?').toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm font-semibold ${person.active ? 'text-uling' : 'text-muted'}`}>
                    {person.display_name}{person.is_me && <span className="font-normal text-muted"> (you)</span>}
                  </span>
                  <span className="block truncate text-sm text-muted">{person.email}</span>
                  {multiBranch && person.role === 'employee' && (
                    person.branch_name
                      ? <span className="block truncate text-xs text-muted">{person.branch_name}</span>
                      : <span className="mt-0.5 block text-xs font-semibold text-warning">Tap to choose their branch</span>
                  )}
                  <PersonStatus person={person} />
                </span>
                <span className="shrink-0 text-sm font-medium text-uling">{roleLabel(person.role)}</span>
                <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing === 'new' && <AddStaff branches={branches} onClose={close} onAdded={reload} />}
      {editing && editing !== 'new' && <EditStaff key={editing.user_id} person={editing} branches={branches} onClose={close} onSaved={reload} />}
    </div>
  )
}

function PersonStatus({ person }) {
  if (!person.active) {
    return <span className="mt-1 inline-block rounded-full bg-puti px-2 py-0.5 text-xs font-semibold text-muted">Turned off</span>
  }
  if (person.must_change_password) {
    return <span className="mt-0.5 block text-xs text-warning">Still using a temporary password</span>
  }
  if (person.last_sign_in_at) {
    return <span className="mt-0.5 block text-xs text-muted">Last signed in {lastSeen.format(new Date(person.last_sign_in_at))}</span>
  }
  return null
}

function AddStaff({ branches, onClose, onAdded }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('employee')
  const [branchId, setBranchId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter their name.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email address.')
    if (needsBranch(role, branchId, branches)) return setError('Choose which branch they work at.')
    setBusy(true)
    setError('')
    const { data, error: failure } = await manageStaff({
      action: 'add', name: name.trim(), email: email.trim(), role, branchId: role === 'employee' ? branchId || null : null,
    })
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
        <label className="block text-sm font-medium text-uling">
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={100} autoComplete="off" placeholder="Ate Joy" className={INPUT} />
          <span className="mt-1 block text-xs font-normal text-muted">Shown on orders they take.</span>
        </label>
        <label className="block text-sm font-medium text-uling">
          Email
          <input type="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="joy@gmail.com" className={INPUT} />
          <span className="mt-1 block text-xs font-normal text-muted">They sign in with this. Nothing is sent to it.</span>
        </label>
        <RolePicker value={role} onChange={setRole} />
        <BranchChoice role={role} value={branchId} onChange={setBranchId} branches={branches} />
        {error && <p role="alert" className="rounded-control bg-danger-bg p-2.5 text-sm text-danger">{error}</p>}
        <button type="submit" disabled={busy} className={`w-full ${button('primary')}`}>
          {busy ? 'Adding…' : 'Add and get a temporary password'}
        </button>
      </form>
    </Sheet>
  )
}

function EditStaff({ person, branches, onClose, onSaved }) {
  const [name, setName] = useState(person.display_name)
  const [role, setRole] = useState(person.role)
  const [branchId, setBranchId] = useState(person.branch_id ?? '')
  const [active, setActive] = useState(person.active)
  const [email, setEmail] = useState(person.email ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const [result, setResult] = useState(null)
  const emailChanged = !person.is_me && email.trim().toLowerCase() !== (person.email ?? '').toLowerCase()
  const changed = name.trim() !== person.display_name || role !== person.role || active !== person.active || emailChanged
    || (branchId || null) !== (person.branch_id ?? null)

  async function save(event) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter their name.')
    if (emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email address.')
    if (needsBranch(role, branchId, branches)) return setError('Choose which branch they work at.')
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('save_staff', {
      p_user_id: person.user_id, p_display_name: name.trim(), p_role: role, p_active: active,
      p_branch_id: role === 'employee' ? branchId || null : null,
    })
    if (failure) {
      setBusy(false)
      return setError(saveError(failure))
    }
    if (emailChanged) {
      const { error: emailFailure } = await manageStaff({ action: 'change-email', userId: person.user_id, email: email.trim() })
      if (emailFailure) {
        setBusy(false)
        onSaved()
        return setError(`The other changes were saved, but not the email: ${emailFailure}`)
      }
    }
    setBusy(false)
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
        <label className="block text-sm font-medium text-uling">
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={100} autoComplete="off" className={INPUT} />
        </label>
        {person.is_me ? (
          <p className="break-all text-sm text-muted">{person.email} · change your email in Settings.</p>
        ) : (
          <label className="block text-sm font-medium text-uling">
            Sign-in email
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={254} autoComplete="off" className={INPUT} />
            {emailChanged && <span className="mt-1 block text-sm font-normal text-muted">Tell them: from now on they sign in with this email. Their password stays the same.</span>}
          </label>
        )}
        <RolePicker value={role} onChange={setRole} disabled={person.is_me} />
        <BranchChoice role={role} value={branchId} onChange={setBranchId} branches={branches} />
        <button
          type="button"
          role="switch"
          aria-checked={active}
          onClick={() => setActive(value => !value)}
          disabled={person.is_me}
          className="flex w-full items-center justify-between gap-4 rounded-control border border-line p-3 text-left disabled:opacity-60"
        >
          <span>
            <span className="block text-sm font-semibold text-uling">Can sign in</span>
            <span className="block text-sm text-muted">
              {active ? 'Turn off when someone leaves. Their name stays on past orders.' : 'Turned off: they cannot see or change anything.'}
            </span>
          </span>
          <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${active ? 'bg-tina' : 'bg-line'}`} aria-hidden="true">
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-surface shadow transition-transform ${active ? 'translate-x-[1.375rem]' : 'translate-x-0.5'}`} />
          </span>
        </button>
        {person.is_me && (
          <p className="text-sm text-muted">You can’t change your own role or access, so the shop always has an owner who can sign in.</p>
        )}
        {error && <p role="alert" className="rounded-control bg-danger-bg p-2.5 text-sm text-danger">{error}</p>}
        <button type="submit" disabled={busy || !changed} className={`w-full ${button('primary')}`}>
          {busy && !confirmReset ? 'Saving…' : 'Save'}
        </button>
      </form>

      {!person.is_me && person.active && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="text-sm font-semibold text-uling">Forgot their password?</h3>
          {confirmReset ? (
            <div className="mt-2 space-y-3">
              <p className="text-sm text-uling">Their current password stops working right away. Continue?</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmReset(false)} disabled={busy} className={`flex-1 ${button('secondary')}`}>Cancel</button>
                <button type="button" onClick={reset} disabled={busy} className={`flex-1 ${button('primary')}`}>
                  {busy ? 'Resetting…' : 'Yes, reset'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted">Give them a new temporary password. They choose their own at next sign-in.</p>
              <button type="button" onClick={() => setConfirmReset(true)} className={`mt-3 w-full ${button('secondary')}`}>
                Give a new temporary password
              </button>
            </>
          )}
        </div>
      )}
      {person.is_me && (
        <p className="mt-5 border-t border-line pt-4 text-sm text-muted">To change your own password, use Change password in the menu.</p>
      )}
      {!person.is_me && (
        <DeleteStaffAccount person={person} action="delete" onDeleted={() => { onSaved(); onClose() }} />
      )}
    </Sheet>
  )
}

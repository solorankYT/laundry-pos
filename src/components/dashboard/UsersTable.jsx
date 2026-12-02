import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

export default function UsersTable() {
  const [result, setResult] = useState(null)

  useEffect(() => {
    const controller = new AbortController()

    async function fetchStaff() {
      const response = await supabase
        .from('staff_profiles')
        .select('user_id, display_name, role, active')
        .order('display_name')
        .abortSignal(controller.signal)

      if (!controller.signal.aborted) setResult(response)
    }

    fetchStaff()
    return () => controller.abort()
  }, [])

  if (!result) return <p role="status" className="text-sm text-ink-600">Loading staff…</p>
  if (result.error) return <p role="alert" className="text-sm text-red-700">Could not load staff. Refresh to try again.</p>
  if (!result.data.length) return <p className="text-sm text-ink-600">No staff accounts are available.</p>

  return (
    <div className="overflow-x-auto rounded-2xl border border-ink-200 bg-surface">
      <table className="w-full text-left text-sm">
        <thead className="bg-ink-50 text-xs text-ink-500">
          <tr>
            <th scope="col" className="px-5 py-2.5 font-medium">Name</th>
            <th scope="col" className="px-5 py-2.5 font-medium">Role</th>
            <th scope="col" className="px-5 py-2.5 font-medium">Access</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {result.data.map(staff => (
            <tr key={staff.user_id}>
              <td className="px-5 py-3.5 text-[15px] font-medium text-ink-900">{staff.display_name}</td>
              <td className="px-5 py-3.5 text-ink-700">{staff.role === 'manager' ? 'Manager' : 'Cashier'}</td>
              <td className="px-5 py-3.5">
                {staff.active
                  ? <span className="text-ink-700">Can sign in</span>
                  : <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-500">Turned off</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

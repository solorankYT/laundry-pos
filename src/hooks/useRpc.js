import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

// Calls a database function and keeps its answer. reload() calls it again.
// data is undefined while the first call runs; error is a message when it failed.
export function useRpc(name, args) {
  const key = JSON.stringify(args ?? {})
  const [state, setState] = useState({ data: undefined, error: '' })
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion(value => value + 1), [])

  useEffect(() => {
    let active = true
    supabase.rpc(name, JSON.parse(key)).then(({ data, error }) => {
      if (!active) return
      if (error) {
        setState(previous => ({
          data: previous.data,
          error: error.code === '42501' || error.code === 'P0002'
            ? error.message
            : 'This could not be loaded. Check the connection and try again.',
        }))
      } else {
        setState({ data, error: '' })
      }
    })
    return () => { active = false }
  }, [name, key, version])

  return { ...state, reload }
}

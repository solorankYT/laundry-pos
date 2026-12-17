import { useEffect, useRef } from 'react'

// Makes the phone's Back button (and a swipe back) close an open sheet or form instead of
// leaving the page. While `active`, the screen gets its own history step; Back calls onBack,
// which decides whether to close (it may ask "Leave without saving?" first). Closing in any
// other way (the X, Save) removes that step again.

// A history.back() still on its way: a new screen waits for it before adding its own step,
// so the browser does not take the new step away instead.
let backPending = null

function stepBack() {
  backPending = new Promise(resolve => {
    const done = () => {
      window.removeEventListener('popstate', done)
      clearTimeout(timer)
      backPending = null
      resolve()
    }
    const timer = setTimeout(done, 500)
    window.addEventListener('popstate', done)
  })
  window.history.back()
}

export function useBackButton(active, onBack) {
  const onBackRef = useRef(onBack)
  useEffect(() => {
    onBackRef.current = onBack
  })

  useEffect(() => {
    if (!active) return
    const token = `overlay-${Math.random().toString(36).slice(2)}`
    const mark = () => window.history.pushState({ ...window.history.state, overlay: token }, '')
    let cancelled = false
    let listening = false

    // Back was pressed: keep this screen's step (so a second Back still lands here) and let
    // the screen decide. If it closes, the cleanup below removes the step.
    const onPop = () => {
      if (window.history.state?.overlay === token) return
      mark()
      onBackRef.current?.()
    }

    const start = () => {
      if (cancelled) return
      mark()
      window.addEventListener('popstate', onPop)
      listening = true
    }
    if (backPending) backPending.then(start)
    else start()

    return () => {
      cancelled = true
      if (!listening) return
      window.removeEventListener('popstate', onPop)
      if (window.history.state?.overlay === token) stepBack()
    }
  }, [active])
}

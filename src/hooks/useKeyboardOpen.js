import { useEffect, useState } from 'react'

const TYPING_INPUTS = ['text', 'search', 'tel', 'email', 'number', 'password', 'url', '']

// True while someone types in a field on a touch screen, i.e. while the on-screen keyboard is up.
// Phone screens use it to hide pinned bars, so the field being typed in keeps the room.
function isTyping(element) {
  if (!element || !window.matchMedia('(pointer: coarse)').matches) return false
  if (element.isContentEditable || element.tagName === 'TEXTAREA') return true
  return element.tagName === 'INPUT' && TYPING_INPUTS.includes(element.getAttribute('type') ?? '')
}

export default function useKeyboardOpen() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let frame
    // On focusout the next field is not focused yet; check after the browser settles focus.
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setOpen(isTyping(document.activeElement)))
    }
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', update)
    update()
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', update)
    }
  }, [])

  return open
}

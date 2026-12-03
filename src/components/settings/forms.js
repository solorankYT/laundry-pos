// Errors the database explains in plain words; anything else gets a general message.
export function saveError(error) {
  return ['22023', '42501', 'P0002'].includes(error?.code)
    ? error.message
    : 'The change could not be saved. Check the connection and try again.'
}

// A standard text field.
export const INPUT = 'mt-1.5 block h-12 w-full rounded-[10px] border border-ink-200 bg-surface px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 outline-none focus:border-bluing-500'

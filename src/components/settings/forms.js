// Errors the database explains in plain words; anything else gets a general message.
export function saveError(error) {
  return ['22023', '42501', 'P0002'].includes(error?.code)
    ? error.message
    : 'The change could not be saved. Check the connection and try again.'
}

// A standard text field.
export const INPUT = 'mt-1.5 block h-12 w-full rounded-control border border-line bg-surface px-3.5 text-sm text-uling placeholder:text-muted outline-none focus:border-tina-ink'

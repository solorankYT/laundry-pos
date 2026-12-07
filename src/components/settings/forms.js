// Errors the database explains in plain words; anything else gets a general message.
export function saveError(error) {
  return ['22023', '42501', 'P0002'].includes(error?.code)
    ? error.message
    : 'The change could not be saved. Check the connection and try again.'
}

// A standard text field: white, 1 px line border, 48 px tall, 2 px Tina focus ring.
// Always pair it with a visible label above it.
export const INPUT = 'mt-1.5 block h-12 w-full rounded-control border border-line bg-surface px-3.5 text-base text-uling placeholder:text-muted outline-none transition-colors focus:border-tina-ink focus:ring-1 focus:ring-tina-ink'

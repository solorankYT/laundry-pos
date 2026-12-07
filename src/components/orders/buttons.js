// Shared button styles: one primary (Tina) action per screen or order, the rest secondary.
// All buttons are at least 48 px tall; add BUTTON.counter for the 56 px counter primary.
export const BUTTON = {
  base: 'inline-flex min-h-12 items-center justify-center gap-2 rounded-control px-4 text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
  primary: 'bg-tina text-white hover:bg-tina-700 active:bg-tina-800',
  secondary: 'border border-line bg-surface text-uling hover:bg-puti active:bg-tina-50',
  quiet: 'bg-puti text-uling hover:bg-tina-50',
  // Destructive: danger text on white. Always confirm in a sheet before voiding or deleting.
  danger: 'border border-line bg-surface text-danger hover:bg-danger-bg',
  counter: 'min-h-14 px-6 text-base',
}

export const button = (kind) => `${BUTTON.base} ${BUTTON[kind]}`

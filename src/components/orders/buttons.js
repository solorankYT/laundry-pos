// Shared button styles: one primary action per screen or order, the rest secondary.
export const BUTTON = {
  base: 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control px-3 text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
  primary: 'bg-tina text-white hover:bg-tina-700 active:bg-tina-800',
  secondary: 'border border-line bg-surface text-uling hover:border-line hover:bg-puti active:bg-puti',
  quiet: 'bg-puti text-uling hover:bg-line',
  danger: 'bg-danger-bg text-danger hover:bg-danger-bg',
}

export const button = (kind) => `${BUTTON.base} ${BUTTON[kind]}`

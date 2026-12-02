// Shared button styles: one primary action per screen or order, the rest secondary.
export const BUTTON = {
  base: 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] px-3 text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
  primary: 'bg-bluing-600 text-white hover:bg-bluing-700 active:bg-bluing-800',
  secondary: 'border border-ink-200 bg-surface text-ink-800 hover:border-ink-300 hover:bg-ink-50 active:bg-ink-100',
  quiet: 'bg-ink-100 text-ink-700 hover:bg-ink-200',
  danger: 'bg-red-50 text-red-700 hover:bg-red-100',
}

export const button = (kind) => `${BUTTON.base} ${BUTTON[kind]}`

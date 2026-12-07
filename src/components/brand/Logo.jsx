import logoUrl from '../../assets/brand/labada-logo.svg'
import logoWhiteUrl from '../../assets/brand/labada-logo-white.svg'

// The Labada logo (brand/logo/svg). Tina mark and Uling wordmark on light backgrounds,
// all white in the dark theme or on Tina (onTina).
export function Logo({ height = 28, onTina = false, className = '' }) {
  const width = Math.round(height * (8003.3 / 1755.5))
  if (onTina) return <img src={logoWhiteUrl} alt="Labada" width={width} height={height} className={className} />
  return (
    <>
      <img src={logoUrl} alt="Labada" width={width} height={height} className={`dark:hidden ${className}`} />
      <img src={logoWhiteUrl} alt="Labada" width={width} height={height} className={`hidden dark:block ${className}`} />
    </>
  )
}

// The washer-door mark alone, drawn in currentColor so it can take any token
// (text-tina-ink, text-tina-200, text-white). Below 32 px it uses the small version,
// which has a thicker ring and gap so it stays clear.
export function Mark({ size = 32, className = '', title }) {
  const small = size < 32
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      fill="currentColor"
    >
      {small ? (
        <>
          <path fillRule="evenodd" d="M0.00,50.00 A50.00,50.00 0 1 1 100.00,50.00 A50.00,50.00 0 1 1 0.00,50.00 Z M16.00,50.00 A34.00,34.00 0 1 0 84.00,50.00 A34.00,34.00 0 1 0 16.00,50.00 Z" />
          <path d="M26.67,44.33 H73.32 A24.00,24.00 0 1 1 26.67,44.33 Z" />
        </>
      ) : (
        <>
          <path fillRule="evenodd" d="M0.00,50.00 A50.00,50.00 0 1 1 100.00,50.00 A50.00,50.00 0 1 1 0.00,50.00 Z M12.50,50.00 A37.50,37.50 0 1 0 87.50,50.00 A37.50,37.50 0 1 0 12.50,50.00 Z" />
          <path d="M19.87,42.68 H80.12 A31.00,31.00 0 1 1 19.87,42.68 Z" />
        </>
      )}
    </svg>
  )
}

// The mark with its water rising from empty to the level line: the "water fill".
// level (0 to 1) is how far up the water stands, so it can show progress; the water
// never goes above the brand's level line and the line never tilts. With fill, the
// water rises once when the mark appears (for example when an order is saved).
// The rise uses the shared motion timing, so reduced-motion turns it off.
export function WaterMark({ size = 32, level = 1, fill = false, className = '', title }) {
  const small = size < 32
  const top = waterTop(level, small ? 24 : 31, small ? 44.33 : 42.68)
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      fill="currentColor"
    >
      <path
        fillRule="evenodd"
        d={small
          ? 'M0.00,50.00 A50.00,50.00 0 1 1 100.00,50.00 A50.00,50.00 0 1 1 0.00,50.00 Z M16.00,50.00 A34.00,34.00 0 1 0 84.00,50.00 A34.00,34.00 0 1 0 16.00,50.00 Z'
          : 'M0.00,50.00 A50.00,50.00 0 1 1 100.00,50.00 A50.00,50.00 0 1 1 0.00,50.00 Z M12.50,50.00 A37.50,37.50 0 1 0 87.50,50.00 A37.50,37.50 0 1 0 12.50,50.00 Z'}
      />
      <path
        className={fill ? 'water-fill' : 'water-level'}
        style={{ '--water-top': `${top}%` }}
        d={small ? 'M26.67,44.33 H73.32 A24.00,24.00 0 1 1 26.67,44.33 Z' : 'M19.87,42.68 H80.12 A31.00,31.00 0 1 1 19.87,42.68 Z'}
      />
    </svg>
  )
}

// How far down (as a percent of the water's height) the water's surface sits so the
// water covers `level` of the full water's area. The bowl is round, so filling by area
// keeps 40% looking like 40%. radius and line are in the mark's 100-unit drawing.
function waterTop(level, radius, line) {
  const clamped = Math.min(Math.max(Number(level) || 0, 0), 1)
  const below = (y) => {
    const d = Math.min(Math.max(y - 50, -radius), radius)
    return radius * radius * Math.acos(d / radius) - d * Math.sqrt(radius * radius - d * d)
  }
  const bottom = 50 + radius
  const goal = clamped * below(line)
  let high = line
  let low = bottom
  for (let step = 0; step < 24; step += 1) {
    const middle = (high + low) / 2
    if (below(middle) > goal) high = middle
    else low = middle
  }
  return ((high + low) / 2 - line) / (bottom - line) * 100
}

// The launch screen: Tina with the white mark at 88 px. index.html draws the same
// screen before the app loads, so the hand-over is seamless.
export function Splash({ label = 'Loading' }) {
  return (
    <div role="status" aria-label={label} className="fixed inset-0 z-[90] grid place-items-center bg-tina">
      <Mark size={88} className="text-white" />
    </div>
  )
}

// A still placeholder block in Tina-50 while content loads (no spinners, nothing loops).
export default function Skeleton({ className = '' }) {
  return <div aria-hidden="true" className={`rounded-control bg-tina-50 ${className}`} />
}

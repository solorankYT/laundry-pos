import Skeleton from './Skeleton'

// Shown for a moment while a page loads for the first time.
export default function PageLoading() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6 lg:p-8">
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-28 rounded-card" />
      <Skeleton className="h-28 rounded-card" />
    </div>
  )
}

import type { ReactNode } from 'react'
import { Button } from './Button.tsx'
import { Failed } from './Empty.tsx'

/** The end of a list that is loaded in pages. */
export function More({ hasMore, loading, error, onMore, children }: { hasMore: boolean; loading: boolean; error: unknown; onMore: () => void; children: ReactNode }) {
  if (error) return <Failed error={error} onRetry={onMore} />
  return hasMore && <Button onClick={onMore} disabled={loading}>{loading ? 'Loading…' : children}</Button>
}

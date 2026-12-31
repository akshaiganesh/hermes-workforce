import type { ReactNode } from 'react'
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'
import { Failed } from './Empty.tsx'
import { Loading } from './Loading.tsx'
import { More } from './More.tsx'

/** A list that loads in pages, with all its states: loading, failed, empty, and more to load. */
export function Pages<P, T>({ list, items, empty, more, children }: { list: UseInfiniteQueryResult<InfiniteData<P>>; items: (page: P) => T[]; empty: ReactNode; more: string; children: (all: T[]) => ReactNode }) {
  if (list.isPending) return <Loading />
  if (!list.data) return <Failed error={list.error} onRetry={() => void list.refetch()} />
  const all = list.data.pages.flatMap(items)
  return (
    <>
      {list.isRefetchError && <Failed error={list.error} onRetry={() => void list.refetch()} />}
      {all.length ? children(all) : empty}
      <More hasMore={list.hasNextPage} loading={list.isFetchingNextPage} error={list.isFetchNextPageError ? list.error : null} onMore={() => void list.fetchNextPage()}>{more}</More>
    </>
  )
}

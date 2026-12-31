import { MutationCache, QueryCache, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, isNotPaired } from './client.ts'

export const keys = { me: ['me'] as const, devices: ['devices'] as const }

/** Trying again helps when nobody answered or the backend failed, never when it refused. */
const worthRetrying = (error: unknown) => error instanceof ApiError && (error.status === 0 || error.status >= 500)

export function createQueryClient(): QueryClient {
  // Whichever request learns that this device was removed, asking `me` again is what sends the user to pairing.
  const onError = (error: unknown) => { if (isNotPaired(error)) void client.invalidateQueries({ queryKey: keys.me }) }
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error, query) => { if (query.queryKey[0] !== keys.me[0]) onError(error) } }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: { queries: { retry: (failures, error) => failures < 2 && worthRetrying(error), networkMode: 'always' }, mutations: { networkMode: 'always' } },
  })
  return client
}

/** Who this browser is. Its error decides between the app, the pairing page and "backend not reachable". */
export const useMe = () => useQuery({
  queryKey: keys.me, queryFn: api.me, retry: false,
  refetchInterval: query => query.state.error && !isNotPaired(query.state.error) ? 3000 : false,
})

export const useDevices = () => useQuery({ queryKey: keys.devices, queryFn: api.devices })

export function usePair() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ code, name }: { code: string; name: string }) => api.pair(code, name),
    onSuccess: () => client.refetchQueries({ queryKey: keys.me }),
  })
}

export function useRemoveDevice() {
  const client = useQueryClient()
  return useMutation({ mutationFn: api.removeDevice, onSuccess: () => client.invalidateQueries({ queryKey: keys.devices }) })
}

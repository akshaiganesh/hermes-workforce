/** Runs one refresh per key at a time. A request during a run causes one more run afterwards, so the last change is never missed. */
export class Latest {
  private readonly running = new Map<string, { again: boolean; done: Promise<void> }>()

  run(key: string, work: () => Promise<void>): Promise<void> {
    const current = this.running.get(key)
    if (current) { current.again = true; return current.done }
    const state = { again: false, done: Promise.resolve() }
    this.running.set(key, state)
    state.done = (async () => {
      do { state.again = false; await work().catch(() => {}) } while (state.again)
      this.running.delete(key)
    })()
    return state.done
  }
}

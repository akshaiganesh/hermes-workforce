/** One id per user action, kept while the same action is tried again, so that repeating it after a lost answer does it only once. */
export class Attempt {
  private current: { id: string; what: string; running?: Promise<unknown> } | undefined
  /** While it runs, the same action again is a double click: it gets the same answer. Once it worked, the same words are a new action. */
  run<R>(action: unknown, act: (id: string) => Promise<R>): Promise<R> {
    const what = JSON.stringify(action)
    if (this.current?.what !== what) this.current = { id: crypto.randomUUID(), what }
    const mine = this.current
    return (mine.running ??= act(mine.id).then(
      answer => { if (this.current === mine) this.current = undefined; return answer },
      error => { mine.running = undefined; throw error },
    )) as Promise<R>
  }
}

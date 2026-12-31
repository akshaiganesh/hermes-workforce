/** One id per user action, kept while the same action is tried again, so that repeating it after a lost answer does it only once. */
export class Attempt {
  private current: { id: string; what: string } | undefined
  id(action: unknown): string {
    const what = JSON.stringify(action)
    if (this.current?.what !== what) this.current = { id: crypto.randomUUID(), what }
    return this.current.id
  }
  /** It worked: the same words again are a new action. */
  done() { this.current = undefined }
}

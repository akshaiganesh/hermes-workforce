/** Wait until `check` gives a truthy value, and return it. */
export async function until<T>(check: () => T | Promise<T>, ms = 15_000): Promise<NonNullable<T>> {
  const deadline = Date.now() + ms
  for (;;) {
    const value = await check()
    if (value) return value as NonNullable<T>
    if (Date.now() > deadline) throw new Error(`Timed out after ${ms} ms waiting for: ${check}`)
    await new Promise(r => setTimeout(r, 50))
  }
}

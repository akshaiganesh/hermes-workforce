/** What a new Bot starts with. Hermes needs a role and instructions for every agent, and the dialog asks for a name and a face only. */
import type { Agent } from '@workforce/protocol'

export const NEW_ROLE = 'Helps with whatever its task says.'
export const newInstructions = (name: string) => `You are ${name}. Do what the task asks, and keep the answer short and clear. Say so when something is missing, and never guess a fact.`
/** What an agent does, in words for the user. Empty while nobody has described it. */
export const aboutOf = (a: Agent | undefined) => { const text = a?.role ?? a?.description ?? ''; return text === NEW_ROLE ? '' : text.replace(/^./u, c => c.toUpperCase()) }

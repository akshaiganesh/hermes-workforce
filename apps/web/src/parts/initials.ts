/** Two letters for a name without a picture. Small words such as "on" are left out. */
export const initials = (name: string) => { const words = name.split(/[^\p{L}\p{N}]+/u).filter(w => /^[\p{Lu}\p{N}]/u.test(w)); return ((words[0]?.[0] ?? name[0] ?? '') + (words.length > 1 ? words.at(-1)![0] : '')).toUpperCase() }

/** Hide things that look like credentials before they reach a log or the timeline. */
const PATTERNS: [RegExp, string][] = [
  [/\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, '$1 [hidden]'],
  [/\b(sk|pk|rk|ghp|gho|ghs|github_pat|xox[abprs]|AKIA|AIza|glpat)[-_]?[\w-]{12,}/g, '[hidden]'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[hidden]'],
  [/((?:password|passwd|secret|token|api[_-]?key|access[_-]?key)["']?\s*[=:]\s*["']?)[^\s"'&,;]+/gi, '$1[hidden]'],
  [/(\/\/[^/\s:@]+:)[^@\s/]+@/g, '$1[hidden]@'],
]
export const redact = (text: string) => PATTERNS.reduce((t, [pattern, to]) => t.replace(pattern, to), text)

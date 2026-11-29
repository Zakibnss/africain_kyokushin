/**
 * Rédaction des journaux serveur (Phase 9 — audit de sécurité).
 *
 * Aucun secret ne doit atteindre stdout/stderr : tokens Bearer, JWT, mots de
 * passe, clés service_role et hashes QR sont systématiquement remplacés.
 */
const PATTERNS: Array<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer ***'],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[jwt]'],
  [/\b(password|passwd|secret|token|api[_-]?key|supabase[_-]?service[_-]?role[_-]?key|service[_-]?role|authorization)\s*[:=]\s*("[^"]*"|'[^']*'|\S+)/gi, '$1=***'],
  [/\b[0-9a-f]{64}\b/gi, '[hash]'],
];

/** Nettoie une chaîne avant tout `console.error`. */
export function redact(value: string): string {
  return PATTERNS.reduce((current, [pattern, replacement]) => current.replace(pattern, replacement), value);
}

/** Journalise un erreur sans ARP : ni stack crue ni objet arbitraire. */
export function logServerError(scope: string, error: unknown): void {
  const source = error instanceof Error ? error : new Error(String(error));
  const code = 'code' in source && typeof source.code === 'string' ? source.code : '';
  const stack = source.stack ? `\n${redact(source.stack)}` : '';
  console.error(`[${scope}] ${redact(source.message)}${code ? ` (${code})` : ''}${stack}`);
}

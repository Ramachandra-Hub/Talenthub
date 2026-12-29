const LEAKED_DETAIL =
  /prisma|postgres|sqlstate|sql|42501|42p01|permission denied|dsa_roster|relation |column |\$queryraw|\$executeraw|econnrefused|password|database url|stack/i;

/** Student-facing API errors must never include database internals. */
export function safeStudentError(fallback: string, err?: unknown): string {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!message.trim()) return fallback;
  if (LEAKED_DETAIL.test(message)) return fallback;
  if (message.length > 160) return fallback;
  return message;
}

export function studentErrorPayload(fallback: string, err?: unknown): { error: string } {
  return { error: safeStudentError(fallback, err) };
}

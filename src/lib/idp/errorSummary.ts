/**
 * What can be logged about an error: its class and, for a driver or storage
 * error, its code. Never the message, which can carry row values, keys or
 * connection details
 */
export const errorSummary = (err: unknown) => ({
  name: err instanceof Error ? err.name : typeof err,
  code:
    (err as { code?: unknown } | null)?.code ??
    (err as { cause?: { code?: unknown } } | null)?.cause?.code,
});

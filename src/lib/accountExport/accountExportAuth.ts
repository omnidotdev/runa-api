import { createHash, timingSafeEqual } from "node:crypto";

/** Outcome of checking the caller's `Authorization` header */
type ExportAuthResult = "ok" | "unauthorized" | "unconfigured";

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/**
 * Check `Authorization: Bearer <key>` against the configured account export
 * key. Fails closed: no configured key refuses every caller. Compares
 * fixed-length digests in constant time, so neither the key's length nor how
 * much of it matched leaks through timing. A Gatekeeper user token or a Runa
 * API token never matches (neither is the key), so only Gatekeeper can call
 * @param authorization - The request's `Authorization` header
 * @param configuredKey - `ACCOUNT_EXPORT_SERVICE_KEY`
 */
export const checkExportAuth = (
  authorization: string | null | undefined,
  configuredKey: string | null | undefined,
): ExportAuthResult => {
  const expected = configuredKey?.trim();
  if (!expected) return "unconfigured";

  const match = /^Bearer (\S+)$/.exec(authorization?.trim() ?? "");
  const presented = match?.[1];
  if (!presented) return "unauthorized";

  return timingSafeEqual(sha256(presented), sha256(expected))
    ? "ok"
    : "unauthorized";
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether an id is a UUID (Gatekeeper user and workspace ids are) */
export const isUuid = (value: string): boolean => UUID_RE.test(value);

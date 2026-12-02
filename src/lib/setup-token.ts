/**
 * Owner-bootstrap token rules.
 *
 * `/api/auth?action=setup` creates the single OWNER account, so the token that
 * guards it is compared in constant time and the comparison rules live here as
 * pure functions — the route, the UI copy and the tests then describe exactly
 * the same rule.
 *
 * Two behaviours matter operationally:
 *  - The token is pasted from a password manager, so accidental leading or
 *    trailing whitespace (a copied newline, a trailing space on mobile) must
 *    never fail an otherwise correct token. Both sides are trimmed.
 *  - Nothing here logs, returns or otherwise surfaces the token value.
 */
import { timingSafeEqual } from "node:crypto";

/** Shortest ADMIN_SETUP_TOKEN the server will accept (see DEPLOYMENT.md). */
export const MIN_SETUP_TOKEN_LENGTH = 32;

/** Trim a submitted token; anything that is not a string is treated as blank. */
export function normaliseSetupToken(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * True when the server holds a token long enough to be used. Callers answer
 * 503 ("setup is not configured") rather than 403 so an unset variable is not
 * mistaken for a typo.
 */
export function isSetupConfigured(expected: string | null | undefined): expected is string {
  if (typeof expected !== "string") return false;
  return expected.trim().length >= MIN_SETUP_TOKEN_LENGTH;
}

/**
 * Constant-time comparison of the submitted token against the configured one.
 * Whitespace around either side is ignored; everything else must match exactly
 * (case-sensitively, including any interior characters).
 */
export function setupTokenMatches(
  provided: unknown,
  expected: string | null | undefined,
): boolean {
  if (typeof expected !== "string") return false;
  const secret = expected.trim();
  const candidate = normaliseSetupToken(provided);
  if (!secret || !candidate) return false;
  // timingSafeEqual throws on length mismatch, so compare lengths first. The
  // length of a random token is not a secret.
  if (candidate.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(candidate, "utf8"), Buffer.from(secret, "utf8"));
}

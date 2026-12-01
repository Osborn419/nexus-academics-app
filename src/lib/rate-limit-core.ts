/**
 * Pure fixed-window rate-limit arithmetic. No database or framework imports
 * so it can be unit-tested directly; the persistence lives in rate-limit.ts.
 */

export interface WindowState {
  count: number;
  resetAtMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** Attempts left in the current window (0 when blocked). */
  remaining: number;
  /** Seconds until the window resets (0 when allowed and fresh). */
  retryAfterSeconds: number;
  /** The state that should be persisted after this attempt. */
  next: WindowState;
}

/**
 * Evaluate one attempt against a fixed window.
 * `state` is the currently stored window (or null for a first attempt).
 */
export function evaluateWindow(
  state: WindowState | null,
  nowMs: number,
  limit: number,
  windowMs: number,
): RateLimitDecision {
  const fresh: WindowState = { count: 1, resetAtMs: nowMs + windowMs };

  if (!state || state.resetAtMs <= nowMs) {
    return { allowed: limit >= 1, remaining: Math.max(0, limit - 1), retryAfterSeconds: 0, next: fresh };
  }

  const count = state.count + 1;
  const next: WindowState = { count, resetAtMs: state.resetAtMs };
  if (count > limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((state.resetAtMs - nowMs) / 1000)),
      next,
    };
  }
  return { allowed: true, remaining: limit - count, retryAfterSeconds: 0, next };
}

/** Normalise a client IP from proxy headers (first X-Forwarded-For hop). */
export function clientIpFrom(forwardedFor: string | null | undefined): string {
  const first = (forwardedFor ?? "").split(",")[0]?.trim();
  if (!first || first.length > 100) return "unknown";
  return first;
}

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { clientIpFrom } from "@/lib/rate-limit-core";

/**
 * Database-backed fixed-window rate limiter.
 *
 * Why the database? The app deploys to serverless platforms (Vercel), where
 * each invocation may be a different instance — an in-memory counter would
 * reset on every cold start and attackers could fan out across instances.
 * A single atomic upsert per guarded request keeps it cheap.
 *
 * FAIL-OPEN BY DESIGN: if the rate_limits table is missing (for example the
 * operator has not applied the latest migration yet) or the query fails, the
 * request is allowed and the problem is logged. A broken limiter must never
 * lock every student out of sign-in.
 */

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function requestIp(request: Request): string {
  return clientIpFrom(request.headers.get("x-forwarded-for"));
}

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  try {
    const result = await db.execute(sql`
      insert into rate_limits (key, count, reset_at)
      values (${key}, 1, now() + make_interval(secs => ${windowSeconds}))
      on conflict (key) do update set
        count = case when rate_limits.reset_at <= now() then 1 else rate_limits.count + 1 end,
        reset_at = case
          when rate_limits.reset_at <= now() then now() + make_interval(secs => ${windowSeconds})
          else rate_limits.reset_at
        end
      returning count, reset_at
    `);
    const row = (result.rows?.[0] ?? null) as { count: number | string; reset_at: Date | string } | null;
    if (!row) return { allowed: true, retryAfterSeconds: 0 };

    const count = Number(row.count);
    const resetAt = new Date(row.reset_at).getTime();
    if (count > limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
      };
    }

    // Opportunistic cleanup (~1% of requests) so stale keys do not pile up.
    if (Math.random() < 0.01) {
      db.execute(sql`delete from rate_limits where reset_at < now() - interval '1 day'`).catch(() => {});
    }
    return { allowed: true, retryAfterSeconds: 0 };
  } catch (error) {
    console.error("rate-limit check skipped (fail-open):", error instanceof Error ? error.message : error);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export function rateLimitResponse(retryAfterSeconds: number, message?: string): Response {
  return new Response(
    JSON.stringify({
      error:
        message ??
        `Too many attempts. Please wait ${Math.ceil(retryAfterSeconds / 60) || 1} minute(s) and try again.`,
    }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(retryAfterSeconds),
      },
    },
  );
}

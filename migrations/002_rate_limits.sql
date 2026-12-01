-- Migration 002 — authentication rate limiting (ADDITIVE ONLY).
--
-- Creates the fixed-window counter table used by src/lib/rate-limit.ts.
-- Safe to run on a live database: it touches no existing tables or data.
-- If you use `npm run db:push` (drizzle-kit), this table is created from
-- src/db/schema.ts automatically and this file is not needed.
--
-- NOTE: the application fails OPEN if this table is missing — sign-in keeps
-- working without rate limiting until the migration is applied.

CREATE TABLE IF NOT EXISTS public.rate_limits (
    key text PRIMARY KEY,
    count integer NOT NULL DEFAULT 0,
    reset_at timestamp with time zone NOT NULL
);

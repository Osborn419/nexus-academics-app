# Database Compatibility Report — connecting the deployed site to Supabase

**Status at the end of R2 (2026-12-01).** This report explains exactly what remains
before the deployed Vercel site can be safely pointed at the new Supabase database
(project `nexus-academics`, ref `lreblnlicpiactqwgvle`, eu-west-2). Per instruction,
`DATABASE_URL` has **not** been changed.

## 1. Schema compatibility — READY ✅

The Supabase database carries migrations 001–007 (37 tables), verified by direct
queries. Because every change after 001/002 is **additive**:

- The **old** application code (currently on `main`) runs against this schema
  unchanged.
- The **new** R2 application code (this branch) uses the new tables and columns
  and degrades gracefully when they are empty (fallback labels, hidden sections).

Verified live on the database: rate-limit upsert/window-reset, one-owner index
(second owner rejected, multiple admins allowed, invalid roles rejected), offering
enrolment join and expired-licence exclusion used by `resolveAccess()`.

## 2. Data state — EMPTY BY DESIGN ⚠️

Every content table has 0 rows. Nothing was invented or mocked. After switching,
the owner must create real content through the admin dashboard:

1. Run one-time **setup** (`/setup`) with the configured owner email +
   `ADMIN_SETUP_TOKEN` → creates the `owner` account.
2. **Courses** (admin → Courses): DCIT 101/103/105, STAT 111, ECON 101, UGRC 110/150.
3. **University structure** is already seeded by migration 007 (UG → CBAS →
   Computer Science, BSc IT, Levels 100–400, 2026/2027 curriculum, First Semester
   term). Attach the created courses to the curriculum and add Section A offerings
   from admin → University (the 007 auto-offering step found no courses because the
   catalogue was empty at migration time).
4. **Materials/quizzes** uploads as before; set access levels per material.

## 3. Exact switch procedure

1. **Merge PR #1** to `main`. This is REQUIRED for production regardless of the DB:
   the current production deploy is in ERROR because `main` predates the committed
   `package-lock.json`.
2. In Vercel → nexus-academics-app → Settings → Environment Variables, set
   `DATABASE_URL` (Production) to the **pooled** Supabase connection string
   (Dashboard → Connect → "Transaction pooler", port 6543, host
   `aws-*.pooler.supabase.com`). Serverless functions must NOT use the direct
   `db.lreblnlicpiactqwgvle.supabase.co:5432` connection — each invocation opens
   fresh connections and the direct limit will be exhausted.
   TLS parameters in the URL are optional: the application sets TLS itself and
   verifies the pooler against Supabase's published root CA
   (`docs/DATABASE-TLS.md`), so a URI with or without `sslmode` works.
3. Confirm `ADMIN_SETUP_TOKEN` is set (≥ 32 chars) for Production.
4. Redeploy. Smoke-test: homepage renders with zero-counts, `/register` works,
   `/setup` creates the owner, rate limiting returns 429 after repeated failed
   logins.

## 4. Known items to watch (not blockers)

| Item | Status |
|---|---|
| `src/db/index.ts` uses `ssl: { rejectUnauthorized: false }` | Works with Supabase; tighten later with the Supabase CA for strict TLS. |
| Legacy plaintext-session fallback in `auth.ts`/`proxy.ts` | Safe to REMOVE in the next release: the new DB has zero legacy sessions. |
| Files stored as `bytea` in Postgres | Counts against the 500 MB free-tier database. Plan: Supabase Storage private bucket + signed URLs behind `/api/files/[id]` for large files. |
| Vercel Blob code path (`materials-blob`, `upload-token`) | No Blob store is connected (no `BLOB_READ_WRITE_TOKEN`); uploads use the DB path. If a Blob store is ever added, note that raw public blob URLs are not revocable — prefer Supabase Storage. |
| `drizzle-kit` workflow | Migrations are applied as SQL files (001–007 live in `migrations/` and in Supabase's migration history). Keep applying via SQL, or adopt drizzle-kit later. |
| Old duplicate Vercel project `nexuss-academics-a1ck` | Delete to avoid confusion. |

## 5. What has NOT been runtime-tested (honest gaps)

- Full HTTP flows against the live database (register → enrol → locked download):
  the build sandbox cannot reach Supabase (restricted egress), the production
  deploy is in ERROR, and preview deployments sit behind Vercel SSO. The access
  logic is covered by 27 unit tests + live SQL semantics tests, but **route-level
  verification must happen on the first deployment after the switch** (step 4
  smoke test above).
- Admin console forms against real data (created via browser) — tested at the
  type/build level only.

## 6. Recommended order

1. Merge PR #1 → production deploy turns green (still on the old/unknown DB).
2. Switch `DATABASE_URL` to the Supabase pooler URL → redeploy.
3. Run setup, create the owner, smoke-test the checklist in §3.
4. Enter the real IT catalogue + offerings via admin.
5. Next release: remove the legacy session fallback; plan Supabase Storage for
   large files.

# Data Migration & Backup Plan

Prepared 2026-12-01 in response to the pre-merge review of PR #1.

## 0. Where the existing data actually lives (verified findings)

Checked via the Vercel API on 2026-12-01, across **both** Vercel projects:

| Project | Production deployments | Result |
|---|---|---|
| `nexus-academics-app` (current) | 1 (commit "Add files via upload") | **ERROR** — `NEXT_NO_VERSION` (repo contained only the ZIP) |
| `nexuss-academics-a1ck` (old) | 3 (all "Add files via upload") | **ERROR** — `npm run build` exited 1 |

**No Nexus Academics deployment has ever gone live.** Consequently no student has
ever registered through a deployed website, and the `DATABASE_URL` stored in
Vercel (value encrypted, not readable via API) has never been used by a running
production app.

The existing IT catalogue, materials, quizzes and any accounts therefore live in
whichever database the owner used while running the app in **local development**
(`npm run dev` with his own `DATABASE_URL`). Only the owner can see that URL —
in `.env.local` on the development machine, or decrypted in Vercel → Settings →
Environment Variables.

> If the development database turns out to be empty too (content only ever
> existed in local test runs that were reset), then there is genuinely nothing
> to migrate and the admin console is the correct way to enter the real
> catalogue. **Run the dry run below to find out — do not assume either way.**

## 1. The migration tool — `scripts/migrate-data.mjs`

One command copies every academic record from the existing database into the new
Supabase database (which already carries migrations 001–007):

```bash
# 1. DRY RUN — prints row counts on both sides, writes nothing:
SOURCE_DATABASE_URL='postgres://...owner's existing DB...' \
TARGET_DATABASE_URL='postgres://postgres:...@db.lreblnlicpiactqwgvle.supabase.co:5432/postgres' \
node scripts/migrate-data.mjs

# 2. EXECUTE — performs the copy, then prints before/after verification:
...same env... node scripts/migrate-data.mjs --execute
```

Properties (all enforced in the script):
- **Read-only on the source.** It never writes to or deletes from the source DB.
- **Primary keys, foreign keys and timestamps preserved exactly** — quiz attempts
  keep pointing at the same students, materials at the same files.
- **Idempotent** (`ON CONFLICT DO NOTHING`): safe to re-run after an interruption.
- Copies only columns both schemas share, so new columns (e.g. `materials.access`)
  take their safe defaults (`'public'`, matching today's behaviour).
- Resynchronises all serial sequences afterwards.
- Prints a source-vs-target row-count table after the copy and flags any table
  where the target holds fewer rows than the source.

## 2. Per-category treatment (review point 4)

| Data | Treatment |
|---|---|
| **Student accounts & passwords** | `profiles` copied with `password_hash` verbatim. The hash format (scrypt `N=16384,r=8,p=1`, salt:hex) is produced and verified by the app itself, so **every existing password keeps working**. Sessions are NOT copied — users simply sign in again (they were also the only plaintext-token risk, so this doubles as the legacy-session cleanup). |
| **Courses** | `courses` copied with IDs intact, including `track`/`level` legacy fields (still used as fallback labels). |
| **Materials & files** | `files` (including `bytea` payloads, copied in small batches) then `materials`. New `access` column defaults to `public` = exactly today's behaviour; `offering_id` stays NULL = course-level resource. |
| **Quizzes & questions** | `quizzes` then `questions`, IDs intact. |
| **Attempts & progress** | `attempts` (scores, answers, timestamps) and `course_progress` copied; history and leaderboard remain identical. |
| **Assignments & submissions** | `assignments` then `assignment_submissions` (bytea uploads included, grades and feedback preserved). |
| **Announcements & forum** | `announcements`, `forum_threads`, `forum_replies`, `forum_reports` copied; author links preserved via identical profile IDs. |
| **Admin ownership** | After the copy, the earliest legacy `admin` account is promoted to **`owner`** (skipped if an owner already exists). Same person, same credentials, plus the right to appoint admins/moderators. |
| Bookmarks, notifications, study sessions, presentations, flashcards, settings | All copied. `settings` carries the semester configuration, so the configured calendar follows the data. |
| NOT copied (deliberately) | `sessions`, `password_reset_tokens` (ephemeral, expire anyway), `rate_limits` (counters). |

After the copy, link the catalogue into the university structure (one-time, in
Supabase SQL editor or via admin console) — the same idempotent statements as
migration 007 steps 5/7/8: curriculum requirements from `track`, Section A
offerings in the current term, offering enrolments from `enrolments`. These are
in `migrations/007_backfill_it_programme.sql` and safe to re-run verbatim.

## 3. Backups & rollback (review point 4)

**Before executing the migration:**
1. Source: `pg_dump --format=custom "$SOURCE_DATABASE_URL" -f nexus-source-$(date +%F).dump`
2. Target: Supabase keeps automatic daily backups (dashboard → Database →
   Backups); additionally run the same `pg_dump` against the target.

**Rollback paths:**
- The source is never modified → rollback of the source is a no-op.
- A bad copy into the target: `pg_restore --clean` the pre-migration target dump,
  or (because the target was empty before the copy) simply `TRUNCATE` the content
  tables and re-run the migration.
- A bad application deploy: Vercel "Instant Rollback" to the previous deployment —
  independent of the database because all schema changes are additive.

## 4. Can the current production app run with DATABASE_URL unchanged? (review point 3)

- **Today:** moot — production has never successfully deployed, so nothing is
  being served and nothing can break. There are no live users to protect *on the
  deployed site*; the records to protect are in the owner's development DB and
  are handled by §1–§3.
- **After merging PR #1, with DATABASE_URL still unchanged:** the R2 code
  requires migrations 002–007 (it selects `materials.access`, the academic
  tables, etc.). If the unchanged `DATABASE_URL` points at a database that only
  has the 001 schema, pages will fail with SQL errors.

**Safe deployment sequence (pick one):**

- **Path A — switch to Supabase (recommended):**
  1. Back up + dry-run + execute the data migration (§1–§3) into Supabase.
  2. Merge PR #1 (fixes the broken build on `main`).
  3. Set `DATABASE_URL` → Supabase **pooler** URL in the same step, redeploy.
  4. Run the smoke test (`docs/SMOKE-TEST.md`).
  — At no point is a working site taken down, because none exists yet.

- **Path B — keep the existing database:**
  1. `pg_dump` backup of it.
  2. Apply `migrations/002…007_*.sql` to it, in order (all additive, no data loss).
  3. Merge PR #1 and redeploy with `DATABASE_URL` untouched.
  — Valid, but leaves production on a database of unknown provider/limits and
  gives up Supabase's backups, migration history and the already-verified schema.

Either path preserves every record. Do not merge before choosing one, because a
merge auto-deploys `main`, and with the current `DATABASE_URL` the result depends
on what that database contains — Path A/B step ordering avoids any window where
the deployed code and the schema disagree.

# Data Migration & Backup Plan

Prepared 2026-12-01 in response to the pre-merge review of PR #1.

## 0. Where the existing data actually lives (verified findings)

Checked via the Vercel API on 2026-12-01, across **both** Vercel projects:

| Project | Production deployments | Result |
|---|---|---|
| `nexus-academics-app` (current) | 1 (commit "Add files via upload") | **ERROR** — `NEXT_NO_VERSION` (repo contained only the ZIP) |
| `nexuss-academics` (original) | 6 (a88e8f1, 43564b7, 0f28e37, 0c9c4d2, af6893b, 46ddc60) | **all ERROR** — first `NEXT_NO_VERSION`, rest `missing_pages_app` (`npm run build` exited 1) |
| `nexuss-academics-a1ck`, `-qb9x`, `-pvmr` (duplicates) | 5 + others (all "Add files via upload") | **all ERROR** — same `missing_pages_app` |

Full per-deployment table: `docs/SOURCE-DB-FORENSICS.md` §2.1. Note that Vercel
expires errored deployments after 30 days, i.e. this evidence is purged around
2026-12-23.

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

### 0.0 Investigation result (2026-12-01): the source is a Neon project

A full sweep of every reachable store settled the question with evidence:

| Source checked | Finding |
|---|---|
| Uploaded ZIP (147 files) | All files extracted into this repo, byte-for-byte — including `scripts/seed.mjs` + `scripts/seed-data/` (full authored catalogue for DCIT101/103/105, ECON101, STAT111, UGRC110/150: week-by-week notes, a revision quiz per course, semester calendar). **No `.env` files or SQL dumps inside.** Seed default DB: `postgresql://postgres:postgres@127.0.0.1:5432/app_db` (local). |
| GitHub (both repos + old repo `nexuss-academics`) | Old repo is a *flattened* upload of the same files (root-level, no folders — the cause of its `missing_pages_app` build failures); seed files byte-identical to ours. No `.env`, no dumps, **0 Actions artifacts, 0 releases, 0 gists** on the account. |
| Vercel (both projects) | `DATABASE_URL` in **both** projects is type `sensitive` → Vercel stores it write-only; the API returns `value: null` for everyone, owner included. Cannot be decrypted. Created 23 Nov 2026. |
| Supabase account | Exactly **one** project — the new `nexus-academics` (created 1 Dec by the agent). The old data is not in Supabase. |
| Google Drive | No database backups. Only two pre-app HTML prototypes from 17 Nov (`nexus-academics.html`, `nexus_academics_stage_1_7_master`). |
| Gmail | **Neon welcome emails, 23 Nov 2026 08:33** (13 min after the old repo was created, provisioned via Vercel — `utm_campaign=onboarding_vercel`): Neon project **`winter-scene-33768626`**, org **`org-orange-forest-22244403`**. No emails from any other DB provider. |

**Conclusion (corrected 2026-12-01 — see `docs/SOURCE-DB-FORENSICS.md`):**

- **Confirmed:** a Neon project `winter-scene-33768626` exists, created
  2026-11-23 08:33 UTC via a Vercel-attributed sign-up link, and it is the only
  database-provider account besides the Supabase project created on 1 Dec.
- **Confirmed:** no Vercel integration was ever installed, so the sensitive
  `DATABASE_URL` (created by hand at 08:46:52 UTC the same morning) was pasted in
  manually — not provisioned by Vercel.
- **Inferred, not proven:** that this sealed URL points at
  `winter-scene-33768626`. A local `app_db` fits the same timeline equally well.
  Proving it needs a hostname read from inside Vercel or a Neon credential —
  routes, and exactly which permission is missing, are in
  `docs/SOURCE-DB-FORENSICS.md` §4.3 and §6.
- **Confirmed:** all 11 production deployments of the original projects are
  `ERROR`, so no deployed app ever queried a database. Any historical records
  came from local development runs, and whether they exist at all is still
  unknown.
- The authored catalogue itself is fully preserved in `scripts/seed-data/` in
  this repo and is recoverable even if Neon turns out to be empty.

**Access limitation (explicit):** Arena has no Neon connector, the sandbox's
network cannot reach Neon, and the GitHub token cannot write repo secrets
(HTTP 403). The 2026-12-01 security review of the Actions workflow found it
sound but *unnecessary* (see `docs/SOURCE-DB-FORENSICS.md` §8) — the hostname of
the sealed variable can be established without any credential leaving Vercel.
Retained for reference only; the credential hand-off would be copying the Neon
connection string into GitHub's encrypted secrets — a web form, no terminal:
*Neon console → project `winter-scene-33768626` → Connect → copy* (or Vercel →
Storage → the database), then *GitHub repo → Settings → Secrets and variables →
Actions → New repository secret → name `SOURCE_DATABASE_URL`, paste value.*
After that, the `Data migration dry run` workflow (`.github/workflows/
migration-dry-run.yml`) inspects the source read-only from a GitHub runner;
its `--execute` mode is deliberately not wired up.

### 0.1 How to identify the source database yourself (no secrets leave your machine)

Check these places **on your own computer / in your own dashboards** — never
paste what you find into chat:

1. **`.env.local` (and `.env`) in your project folder — start here.** This is the
   folder where you ran `npm run dev`, so this file holds the database the app
   actually talked to. Open it in Notepad / TextEdit (not a terminal), find the
   line beginning `DATABASE_URL=`, and read only the part between `@` and the
   next `/`. That single fragment tells us the provider. Do not copy the line.
2. **Vercel dashboard — expect to be refused.** Both `DATABASE_URL` variables are
   type **Sensitive**, which Vercel will not decrypt for anyone, owner included:
   there is usually **no eye icon** on them. That is by design, not a mistake on
   your side, and it is exactly why the value cannot be recovered. Glancing is
   still useful for one datum: whether the row is labelled `Sensitive` (sealed)
   or `Encrypted` (revealable). Only if it is *Encrypted* does the eye icon show
   you a hostname — and even then, do not paste it anywhere. Note only the
   provider word from the table below.
3. **Identify the provider from the hostname** in that URL (you only need to
   tell me the *provider*, never the URL itself):

   | Hostname contains | Provider |
   |---|---|
   | `localhost` / `127.0.0.1` | Local PostgreSQL on your machine (incl. Docker) |
   | `supabase.co` / `supabase.com` | Supabase (a different project from the new one if the ref ≠ `lreblnlicpiactqwgvle`) |
   | `neon.tech` (often `ep-…aws.neon.tech`) | Neon — also what Vercel Postgres provisions |
   | `vercel-storage.com` | Vercel Postgres |
   | `railway.app` / `rlwy.net` | Railway |
   | `render.com` (`dpg-…`) | Render |
   | `rds.amazonaws.com` | AWS RDS |

4. **Confirm it holds the data** without any tooling: open the provider's SQL
   console (or `psql`) and run
   `select (select count(*) from profiles) as students, (select count(*) from courses) as courses, (select count(*) from materials) as materials;`
   Non-zero numbers = that is the source. All of this stays between you and
   your database.

The app's own code gives no further clue: it uses the generic `pg` driver with
whatever `DATABASE_URL` it is given, and its docs mention Neon, Supabase and
Railway as equally supported — so the environment variable is the only record.

### 0.2 Configuring credentials securely (never in chat, never in Git)

1. In the project folder **on your machine**, create a file named
   **`.env.migration`** next to `package.json`:

   ```
   SOURCE_DATABASE_URL=postgresql://...your existing database...
   TARGET_DATABASE_URL=postgresql://...the new database...
   ```

2. This filename is **gitignored** (as are `.env` and `.env.local`), so it
   cannot be committed; the migration script loads it automatically. This also
   keeps the URLs out of your shell history, unlike `VAR=... node ...`.
3. Run the script from that folder. When finished, delete `.env.migration`.
4. If a URL was ever pasted anywhere public, rotate that database password at
   the provider afterwards.

## 1. The migration tool — `scripts/migrate-data.mjs`

One command copies every academic record from the existing database into the new
Supabase database (which already carries migrations 001–007). With credentials
in `.env.migration` (§0.2):

```bash
node scripts/migrate-data.mjs            # 1. DRY RUN — full preflight audit, writes nothing
node scripts/migrate-data.mjs --execute  # 2. EXECUTE — aborts on blockers, copies, verifies
node scripts/migrate-data.mjs --verify   # 3. VERIFY — re-compare row counts any time
```

**Strict by design — it stops rather than silently skipping:**

- **The source can never be modified.** Beyond "the script contains no writes",
  the source session is forced read-only at the PostgreSQL level
  (`default_transaction_read_only = on`) and all reads run inside a single
  `REPEATABLE READ READ ONLY` snapshot — so the copy is also *consistent* even
  if something writes to the source mid-run.
- **Preflight audit** (runs in dry run, and again before every `--execute`;
  any blocker → abort with exit 1, nothing copied):
  - a source table not in the migration plan → **blocker** (would mean lost data);
  - a planned table missing from the target → **blocker** (schema not migrated);
  - a source column with no target counterpart → **blocker**, with the count of
    non-null values that would be dropped;
  - a shared column whose types differ → **blocker** (no "same name = same
    structure" assumption — every column's type is compared);
  - a target `NOT NULL` column with no default that the source can't supply,
    or source NULLs where the target forbids them → **blocker**.
  - Deliberate exceptions require explicit flags (`--allow-extra-tables`,
    `--allow-dropped-columns`) *after* reviewing the dry-run report — nothing
    is ever skipped silently.
- **Primary keys, foreign keys, timestamps and password hashes copy verbatim** —
  attempts keep pointing at the same students, materials at the same files.
- **Idempotent retries:** `ON CONFLICT DO NOTHING` on the primary key means an
  interrupted run can simply be re-run; every "already existed, left untouched"
  row is counted and printed, so a genuine duplicate-ID clash shows up in the
  numbers instead of disappearing.
- New target-only columns take their safe defaults (e.g. `materials.access` →
  `'public'`, today's behaviour). Verified against the live target: **every**
  `NOT NULL`-without-default column in all 21 planned tables is an original
  001-schema column, so no new column can fail an insert.
- Large `bytea` rows (`files`, `assignment_submissions`) copy in batches of 25.
- Serial sequences are resynchronised after the copy.
- **Post-copy verification is enforcing:** if any planned table ends with fewer
  target rows than source rows, the script prints which tables and **exits 2 —
  it never reports success when data is missing.** Exit 0 means every planned
  source row is on the target.

Ephemeral tables are deliberately not copied (and the dry run says so):
`sessions` (users sign in again), `password_reset_tokens` (expire within the
hour), `rate_limits` (counters).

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
- **Build: yes, unconditionally.** The CI `verify` job builds the full app
  against a service PostgreSQL that has **no schema at all** and passes — the
  production build never queries the application schema. So merging cannot
  produce a build failure because of the database.
- **Run: only against a database carrying migrations 002–007.** The R2 code
  selects `materials.access`, the academic tables, etc. Pointed at a 001-only
  database, pages return 500s with SQL errors.
- **But it cannot damage the old database.** The application never creates,
  drops or alters tables at runtime (no auto-migration; `drizzle-kit` is not
  invoked by the app), and it has no delete path that runs without an admin
  clicking it. The worst outcome of accidentally deploying R2 code against the
  old DB is error pages — annoying, not destructive.
- **Avoiding even that:** treat *merge* and *environment change* as one cutover
  operation performed back-to-back (Path A below). If you want a hard guarantee
  that merging alone deploys nothing, temporarily disable auto-deploy first
  (Vercel → Project → Settings → Git → Ignored Build Step → `exit 0`), then
  re-enable it when the environment is ready.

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

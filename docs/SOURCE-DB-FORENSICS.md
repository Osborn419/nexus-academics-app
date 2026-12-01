# Source-database forensics — complete evidence record

Prepared 2026-12-01, updated after the diagnostic-deployment review.
Read-only investigation: nothing was migrated, deleted, merged, or repointed.

> **RESOLVED 2026-12-01** — the questions in this file are now answered by direct
> read-only connection to the database itself. Provider: **Neon, confirmed**.
> Data: **zero rows in all 10 tables**. See `docs/RECOVERY-REPORT.md` for the
> final report and `docs/legacy/ORIGINAL-DB-SCHEMA.sql` for the only surviving
> artifact. This file is retained as the forensic record of how that was
> established, including the parts that were inference at the time.

Every statement below is tagged:

- **CONFIRMED** — read directly from an authoritative record (Vercel API, Gmail provider
  search, Drive provider search, repository hashes).
- **INFERRED** — a conclusion that follows from confirmed facts but has not been proven.
- **UNKNOWN** — cannot be established with the access currently available.

---

## 1. The diagnostic deployment `dpl_EQ4hWAiYmMvLcqse4nNoXxkgZUzm`

### 1.1 Exact status — **CONFIRMED**

| Field | Value |
|---|---|
| Project | `nexuss-academics-a1ck` — `prj_NZXqhDKewhiGGFx6DCAyxzBEJK2P` (legacy, unused) |
| Target | production |
| State | **`ERROR`** |
| Started / ready | 2026-12-01 18:53:55 UTC → 18:53:59 UTC (about 4 s) |
| `errorCode` | **`NEXT_NO_VERSION`** |
| `errorMessage` | `No Next.js version detected. Make sure your package.json has "next" in either "dependencies" or "devDependencies"...` |
| `errorStep` | `buildStep` |
| Files in deployment | 2 (`package.json`, `api/inspect.js`) |
| Functions created | **none** |

### 1.2 Build log, in full (the only 13 lines produced)

```
Running build in Washington, D.C., USA (East) – iad1
Build machine configuration: 2 cores, 8 GB
Retrieving list of deployment files...
Previous build caches not available.
Downloading 2 deployment files...
Running "vercel build"
Vercel CLI 68.0.0
Your application is being built using `next build`. ...
Installing dependencies...
npm warn Unknown env config "cache-dir" ...
added 14 packages in 1s
Warning: Could not identify Next.js version, ensure it is defined as a project dependency.
Error: [NEXT_NO_VERSION] No Next.js version detected. ...
```

There is **no runtime log**, because no function was ever deployed.

### 1.3 Why it failed — and why that is the safe outcome

The legacy project has the framework preset `nextjs` saved on it. The build
pipeline therefore insists on a `next` dependency before it will build anything,
even though a plain serverless-function API does not need Next.js. The build
stopped at that check.

**Nothing executed.** The inspector file was uploaded and dependency-installed;
its handler was never invoked, never opened a database connection, and never read
a row. No build or runtime step printed, evaluated, or transmitted any environment
variable value.

### 1.4 What the diagnostic does, precisely

One file, `api/inspect.js` (serverless function), 3.0 KB:

1. Reads `process.env.DATABASE_URL` **inside Vercel** — the value never leaves the
   platform, and is never written to a response, a log, or a file.
2. Derives `new URL(DATABASE_URL).hostname` and returns **only the hostname**
   (e.g. `ep-xxxx.eu-central-1.aws.neon.tech` or `db.lreblnlicpiactqwgvle.supabase.co`).
   User-name, password, port and query parameters are not read into the output.
3. Opens one connection, then immediately executes
   `SET default_transaction_read_only = on` and
   `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` — a database-enforced
   read-only transaction. `ROLLBACK` at the end. Any write attempt would be
   rejected by PostgreSQL, not merely by convention.
4. Queries catalogue metadata only:
   `information_schema.tables` / `.columns` for the `public` schema,
   `count(*)` per table,
   and three aggregates over `profiles` (`count`, `min(created_at)`,
   `max(created_at)`).
   It selects **no row contents** — no names, emails, student IDs, marks, answers.
5. Total work is bounded: 8 s connect timeout, 8 s statement timeout.

### 1.5 Does it send anything outside Vercel? — **CONFIRMED: no**

- The handler makes exactly one outbound network call: to the database host that
  Vercel's own `DATABASE_URL` already points at. That is the database talking to
  itself in place; nothing is forwarded to any third party.
- No `fetch`, `http`, `https`, `dns`, or webhook call exists in the file. The only
  package dependency is `pg` (PostgreSQL client).
- The result is returned as the HTTP response body to whichever caller presents
  the token — i.e. me, inside this session, reading the Vercel deployment URL.
- The deployment is protected by Vercel SSO (`ssoProtection: all_except_custom_domains`)
  and additionally by the 256-bit token check.

### 1.6 Secrets audit of the deployment — **CONFIRMED: none present**

| Surface | Contains a credential? |
|---|---|
| `api/inspect.js` | **No.** Only `require("pg")`, a random 256-bit hex access token, and SQL. The token is a one-off value generated for this single file; it authorises nothing outside that function and is not used anywhere else. |
| `package.json` | **No.** `{"name":"db-inspect","private":true,"dependencies":{"pg":"8.16.3"}}`. |
| Build log | **No.** No environment value is printed; the only credential-adjacent strings are the *names* `DATABASE_URL` / `ADMIN_SETUP_TOKEN`, which Vercel itself lists in deployment metadata for every project. |
| Deployment output | **No.** No static output, no artifact upload, no response body containing a value. |
| Repository | **No.** The harness lives untracked in `scripts/vercel-inspect/` and is **not committed** to the branch. |

The deployment remains **in place and untouched** pending your review, as asked.
No project settings, environment variables, domains, or data were modified.

---

## 2. Vercel project inventory (legacy era) — **CONFIRMED**

| Project | ID | Created (UTC) | Env vars | Production deployments |
|---|---|---|---|---|
| `nexuss-academics` | `prj_dzUDf8w2B9l6xiEZWbSOma9ZrmHx` | 2026-11-23 08:46:52 | `DATABASE_URL` (`QcFIIrrAfIp7ZWPW`, sensitive), `ADMIN_SETUP_TOKEN` (`aT16FGDkxyVXcNQ4`, sensitive) | **6 — all ERROR** |
| `nexuss-academics-a1ck` | `prj_NZXqhDKewhiGGFx6DCAyxzBEJK2P` | 2026-11-23 09:52:55 | `DATABASE_URL` (`3hwSq9cH3UngpfU7`, sensitive), `ADMIN_SETUP_TOKEN` (`KoLFvsMOWREEUo8O`, sensitive) | **5 — all ERROR** |
| `nexuss-academics-qb9x` | `prj_p6iYwZVP4wdtXckkRd0Z75a6M4Fn` | 2026-11-23 09:52:26 | not inspected (list result truncated) | ERROR |
| `nexuss-academics-pvmr` | not inspected (list result truncated) | 2026-11-23 09:52 | not inspected | not inspected |
| `nexus-academics-app` | `prj_jN0m59aGPqV0nCcxIvtdsQF8J3pH` | 2026-11-23 13:40 | `DATABASE_URL` (`j41tnq583eI2wLN7`), `ADMIN_SETUP_TOKEN` (`iPdcm4SOGqu0sb1y`) | READY (this repo, PR #1) |

### 2.1 The original app never ran — the single most important finding

Every production deployment of the original project failed:

| # | Commit | Started (UTC) | Failure |
|---|---|---|---|
| 1 | `a88e8f1` | 2026-11-23 08:47:22 | `NEXT_NO_VERSION`, after 3 s |
| 2 | `43564b7` | 08:56:49 | `missing_pages_app` — `npm run build` exited 1 |
| 3 | `0f28e37` | 09:15:18 | `missing_pages_app` |
| 4 | `0c9c4d2` | 09:20:22 | `missing_pages_app` |
| 5 | `af6893b` | 13:38:40 | `missing_pages_app` |
| 6 | `46ddc60` | 13:40:38 | `missing_pages_app` |

Cause (already established in §0 of `docs/DATA-MIGRATION.md`): the old GitHub
repository is a *flattened* upload — every file at repository root, no `app/`
or `pages/` directory — so Next.js refused to build it.

**Consequence:** no production Vercel function has ever connected to any database.
No student can have registered through, or been served by, a deployed Nexus
Academics site. Any records that exist in the Neon project (if any) were produced
by running the app **locally** against that database.

### 2.2 Time bomb on the evidence — **CONFIRMED**

All legacy projects carry `deploymentExpiration: 30 days`. The errored
deployments from 2026-11-23 will be purged around **2026-12-23**, taking these
build logs and the `a88e8f1` record with them. This document is therefore the
durable copy; it is committed to the repo.

---

## 3. Probe results

### 3.1 Vercel event log: does anything connect the legacy project to Neon?

**Result: no such record exists — and that is itself the finding.**

Paginated, small-window queries (identical large queries truncate) returned the
account's *complete* activity history for the relevant hours. From team creation
until 08:50 UTC on 2026-11-23 there are exactly four events:

1. 05:55:32 — `team` — "You created Team frimpongrobert67-9984"
2. 08:46:52 — `project-created` — "You created project nexuss-academics"
3. 08:47:22 — `deployment` — `a88e8f1` → production
4. 08:47:22 — `aliases-assigned`

There is **no `store-created`, storage, marketplace, or integration event at any
point** — and the same window queried with a tighter cursor (until 08:42 UTC)
confirms the history is exhausted at the team-creation event.

Two independent confirmations that no Vercel integration created the database:

- Every `DATABASE_URL` record carries `"configurationId": null`. Variables
  injected by a Vercel Marketplace/storage integration carry a configuration ID
  pointing at that integration.
- Each project has exactly **two** variables, both `sensitive`, both with the same
  `created_at` millisecond as the project itself (i.e. typed into the import
  form). A provisioned Neon database injects a whole family of variables
  (`POSTGRES_URL`, `PGHOST`, `PGUSER`, `NEON_PROJECT_ID`, …). None exist.

**Correction to the earlier report:** the Neon project was *not* created by an
installed Vercel integration. The Neon welcome email carries
`utm_campaign=onboarding_vercel`, which means the signup was reached through a
Vercel landing link — a marketing attribution, not an integration resource. The
connection string was then pasted by hand into Vercel's environment-variable form.

### 3.2 Supabase password-rotation capabilities

The Supabase connector exposes 40 tools. **None of them resets the database
password.** Specifically available:

| Capability | Tool(s) | Effect on the exposed password |
|---|---|---|
| Create / delete / rename *API keys* (anon, service_role) | `create_api_key`, `delete_api_key`, `update_api_key`, `list_api_keys` | none — different credential |
| Auth/JWT settings, signup rules, token rotation | `update_auth_config` | none |
| Project create (supplies a fresh `db_pass`), pause/restore, rename | `create_project`, `pause_project`, `restore_project`, `update_project` | only for a *new* project |
| SQL execution (so `ALTER USER postgres WITH PASSWORD …` is technically possible) | `execute_query` | rotates, but risks severing the connector's own connection mid-flight |
| Branching, edge functions, function secrets, migrations, snippets | various | none |

**Missing capability, named precisely:** the Supabase Management API endpoint
`PUT /v1/projects/{ref}/database/password` (dashboard: *Project Settings →
Database → Reset database password*) is **not exposed** by the connected Supabase
app. Rotation therefore cannot be performed non-disruptively by me today with the
tools available.

### 3.3 Gmail findings — **CONFIRMED**

Provider-wide search (`postgresql://`, `postgres://`, `"connection string"`,
`neon.tech`, including spam and trash): **7 messages**, all previously catalogued.

- Neon welcome / onboarding, 2026-11-23 **08:33 UTC** — names project
  `winter-scene-33768626`, organisation `org-orange-forest-22244403`,
  `utm_campaign=onboarding_vercel`.
- Neon changelog, 2026-11-27. Neon product feedback request, 2026-11-26.
- Supabase and Composio notices.

**No connection string, host, password, or project-URL appears in any email.**
No message from any other database provider exists. This avenue is exhausted.

### 3.4 Google Drive findings — **CONFIRMED**

Full-text search (`postgresql`, `neon.tech`) and name search (`.env`) return
**0 files**. Drive holds only two pre-app HTML prototypes dated 17 Nov
(`nexus-academics.html`, `nexus_academics_stage_1_7_master`). No backups, no dumps.

---

## 4. Is Neon `winter-scene-33768626` the original database?

### 4.1 What is **CONFIRMED**

1. A Neon project `winter-scene-33768626` (org `org-orange-forest-22244403`)
   exists and was created **2026-11-23 08:33 UTC**, reached through a
   Vercel-attributed landing page.
2. The original Vercel project was created **08:46:52 UTC the same day**, and its
   `DATABASE_URL` variable was created **in that same second**, by hand
   (`configurationId: null`, no companion Postgres variables).
3. It is the **only** database-provider account in existence other than the
   Supabase project created today. There is no second candidate.
4. No Vercel integration resource was ever installed, so Vercel cannot itself
   answer the question.
5. The original app **never ran in production**, so Vercel holds no runtime log in
   which the database host would appear.

### 4.2 What is only **INFERRED**

That the sealed `DATABASE_URL` string points at `winter-scene-33768626`.

The inference is strong — sole provider, 13 minutes apart, one hand-entered
variable — but it is *not proof*. A local `postgresql://postgres:postgres@127.0.0.1:5432/app_db`
(which is what `scripts/seed.mjs` defaults to) would fit the same timeline.

### 4.3a Correcting route B: where the glance actually works

Vercel's `sensitive` variable type is write-only **for everyone, including the
project owner**: there is no reveal control in the dashboard and the API returns
`value: null`. Both legacy `DATABASE_URL` variables are `sensitive`. So "open
Vercel and read the value" fails by design, and its failure proves nothing.

What remains readable by the owner, without a terminal and without pasting
anything:

1. **`.env.local` in the folder where `npm run dev` was run.** This is the file the
   app actually used in development, and therefore the most likely home of the
   data. The fragment between `@` and the following `/` names the provider.
2. **`console.neon.tech` with the same login used on 23 Nov.** The project
   `winter-scene-33768626` will appear; its *Tables* view shows table names and
   row counts directly. "Empty" vs "has tables, N rows in `profiles`" answers the
   data question even if the host question stays open.
3. **Vercel row label only** — `Sensitive` (sealed) vs `Encrypted` (revealable).
   Useful as a datum; never as proof.

### 4.3 What would turn it into proof

| Route | Requires | Status |
|---|---|---|
| **A.** Runtime read inside the legacy Vercel project printing **only** the hostname | One more deployment to the dead project, with `next` present so the preset's precheck passes | **Ready to run — awaiting your approval (§5)** |
| **B.** You look yourself and report one word | your eyes, nothing pasted | **chosen 2026-12-01**; see `docs/SOURCE-DB-FORENSICS.md` §4.4 for the corrected procedure — Vercel normally refuses to reveal `sensitive` values, so the productive glance is `.env.local` on the dev machine and the Neon console, not the Vercel eye icon |
| **C.** Neon API / console: `GET /api/v2/projects` with an API key | a Neon credential + a Neon connector | **not available** (see §6) |

Note that even a confirmed host proves only *which server*; whether it contains
your students' records still needs the read-only inventory of §1.4.

---

## 5. Proposed decisive experiment (needs your approval)

Same intent as before, corrected for the framework precheck:

- **5 small files** in the same unused legacy project: `package.json` (adds
  `next`, `react`, `react-dom`, plus `pg`), `pages/index.js` (a static "nothing to
  see" page), and the unchanged `pages/api/inspect.js`.
- Output is limited to: the **hostname shape** (`…neon.tech`,
  `…supabase.co`, `…vercel-storage.com`, `localhost`), the PostgreSQL server
  version string, the list of `public` tables with **row counts**, and
  `count/min/max(created_at)` over `profiles`.
- **No credential, no connection string, no row contents, no student data** is
  returned or logged. The read is enforced read-only by PostgreSQL.
- Afterwards the deployment is deleted; the legacy project's settings and
  environment variables are left exactly as they are.

This is the only method left that can answer the question without a credential
hand-off. If you would rather not touch the legacy project at all, the honest
position is the one recorded in §4.2: provider identified with high confidence,
host unproven, data contents unknown — and the migration procedure stays blocked
at "source not readable", not at "source absent".

---

## 6. Exactly what access is missing (no credential requested)

| Missing capability | Where it would come from | Blocks |
|---|---|---|
| `secrets: write` on `Osborn419/nexus-academics-app` | GitHub token scopes — `gh secret set` returns **HTTP 403 "Resource not accessible by integration"** | the CI-dry-run route to reading the source |
| A **Neon** connector (project list + one read-only query), or `GET /v1/storage/stores` / Marketplace-integration endpoints on the Vercel app | Arena connectors — `neon` reports **unsupported**; the Vercel app exposes projects, deployments, environment variables, domains, teams, webhooks, feature flags only | confirming the host and reading the data from outside Vercel |
| Database-password reset on Supabase | `PUT /v1/projects/{ref}/database/password` — not exposed | rotating the exposed password today |
| Outbound Postgres from this sandbox | sandbox network policy | connecting directly even with a URL |

Because route A above needs none of these, it remains the recommended path.

---

## 7. Exposed Supabase password — status and rotation plan

**Status:** the password for `lreblnlicpiactqwgvle` was exposed in an earlier
session's chat transcript. Treat it as **compromised**; it cannot be un-exposed.

**Exposure radius (CONFIRMED):** nothing live depends on it. PR #1 is unmerged,
the new Vercel project's `DATABASE_URL` has never been read by a running
production app, and the database holds only migrations 001–007 plus the seed
catalogue — no real student data. There is no confidentiality loss to date.

**Rotation options, least disruptive first:**

1. **At cutover (recommended).** Rotate in the same change-set that first points
   production at Supabase: set the new password in Supabase, then immediately
   update the Vercel variable and the gitignored `.env.migration`. Because the
   credential is not yet in use, the visible window is nil. Requires either the
   missing Supabase endpoint (§3.2) or your click in *Project Settings →
   Database*.
2. **Fresh project.** Create the production Supabase project with a new
   password generated at creation (`create_project` takes `db_pass`), migrate
   001–007 and the catalogue into it, delete the current one. No reset endpoint
   needed; slightly more work, fully within my tools.
3. **`ALTER USER postgres WITH PASSWORD …` via `execute_query`.** Technically
   possible, but it would invalidate the connector's own connection and any
   client mid-swap. Not recommended.

**Not urgent, but do not carry the old password forward:** whatever is chosen,
the value in `PGPASSWORD`/`DATABASE_URL`, in `.env.migration`, and in Vercel must
be replaced — never reused — at the cutover.

---

## 8. Security review of the GitHub Actions dry-run workflow

Recorded here because it was required before any Actions-secret usage.

| Risk | Assessment |
|---|---|
| Trigger surface | `workflow_dispatch` (unavailable until merged, since GitHub only offers manual dispatch on the default branch) **or** a push that modifies `.github/migration-dry-run-trigger` on branch `arena/f72a93e3-nexus-academics-app`. Only the agent writes that branch; a push to it is the same trust level as a commit. |
| Fork / PR exposure | **None.** The workflow has no `pull_request` trigger, so secrets are never offered to forked code. |
| Third-party actions | **None.** Only `actions/checkout@v4` and `actions/setup-node@v4` (first-party, pinned to major). No `curl \| bash`, no package post-install scripts, no unpinned third-party action. |
| Log exposure | Connection strings are read from `secrets.*` into env vars; GitHub masks secret values in logs. `migrate-data.mjs` never prints a URL — it prints table names, counts and column types. |
| Artifacts | **No `actions/upload-artifact` step exists**, so no schema or data leaves the runner as a retained artifact. |
| Destructive reach | `--execute` is deliberately unreachable from the workflow; `--inspect-source` forces a read-only transaction and opens no target connection. |
| Residual risk | A malicious change *to the branch* could exfiltrate the secret from a runner. Accepted only because the branch is agent-only. |

**Net:** the workflow is sound, but it is now redundant — route A in §5 reaches the
same answer without handing any credential to GitHub at all.

---

## 9. Where this leaves the project

- The authored catalogue (courses, materials, quizzes, semester calendar) is
  **fully preserved in this repository**, byte-identical to the original —
  verified by SHA-256 in an earlier pass.
- Whether any *historical* records (accounts, attempts, progress, forum posts)
  exist is **UNKNOWN**, and cannot become known without one of the routes in §4.3.
- Nothing has been migrated, merged, or repointed. PR #1 remains open with all
  checks green; production `DATABASE_URL` is untouched.

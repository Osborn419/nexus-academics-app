# Catalogue Seed Plan — create-only, execute nothing yet

Status: **prepared, not executed.** Target database currently holds **0** courses, materials,
quizzes, questions, flashcards, announcements, settings, profiles, attempts, offerings and
curriculum rows (verified 2026-12-01, see §9). Nothing in this document has been written to
either database.

Source of truth for content: the seven authored packs in `scripts/seed-data/*.mjs`.
Source of truth for the schema: `src/db/schema.ts` + migrations `drizzle/0001…0007`.

---

## 1. Guarantees

| Guarantee | How it is enforced |
| --- | --- |
| Cannot overwrite an existing row | Only `INSERT`. Every statement is either `ON CONFLICT … DO NOTHING` or `INSERT … SELECT … WHERE NOT EXISTS`. There is no `UPDATE` anywhere in the seeder (asserted by a test). |
| Cannot delete anything | `DELETE` is refused unless the run is `--rollback`, and even then it is limited to the ids recorded in that run's manifest. An allow-list of SQL verbs (`insert/select/with/set/begin/commit/rollback`) is checked before every statement is sent. |
| Cannot duplicate on re-run | Natural keys are checked first (§4). Re-running the seeder after a successful run inserts **0** rows and prints what it skipped. |
| Cannot half-seed | One transaction; any error rolls back every row of the run. |
| Cannot touch an administrator's quiz | Questions are only attached to quizzes that *this run* created. If a quiz with the same title already exists, it is skipped and its questions are left untouched. |
| Cannot run by accident | `--execute` requires `SEED_CONFIRM=yes`; the default with no flags is a plan that prints and exits without connecting. |

Implementation: `scripts/seed-catalogue.mjs` (~500 lines, no ORM — explicit SQL so it can be
reviewed line by line). Regression tests: `tests/seed-catalogue.test.mjs`.

---

## 2. Verified inventory (from the authored packs)

| Course | Title | Track | Materials | Quiz | Questions | Points |
| --- | --- | --- | --- | --- | --- | --- |
| DCIT 101 | Introduction to Computer Science | core | 6 (weeks 1–5 + 1 link) | Weeks 1–4 examination (`exam`, 12 min) | 6 | 8 |
| DCIT 103 | Office Productivity Tools | core | 7 (weeks 1–6 + 1 link) | Microsoft Word revision test (`practice`, 10 min) | 6 | 8 |
| DCIT 105 | Mathematics for IT Professionals | core | 6 | revision test (`practice`, 12 min) | 6 | 8 |
| ECON 101 | Introduction to Economics I | core | 6 | revision test (`practice`, 12 min) | 6 | 8 |
| STAT 111 | Introduction to Statistics and Probability I | core | 6 | revision test (`practice`, 12 min) | 6 | 7 |
| UGRC 110 | Academic Writing I | elective | 6 | revision test (`practice`, 12 min) | 6 | 8 |
| UGRC 150 | Critical Thinking and Practical Reasoning | elective | 6 | revision test (`practice`, 12 min) | 6 | 8 |

Totals: **7 courses · 43 materials · 7 quizzes · 42 questions · 55 points · 48.8 KB of authored
notes**, plus 3 semester settings, 1 announcement and 15 flashcards.

Material kinds present: `slides`, `notes`, `lab`, `link`. Question types present: `single`,
`multiple`, `boolean`, `short`. Answer keys are stored exactly as authored:
`single` → the option **string**, `multiple` → an array of the correct option strings,
`boolean` → a JSON boolean, `short` → the authored model answer. Nothing is re-typed,
re-ordered or "corrected"; the seeder validates every question and aborts the transaction if a
key does not exist among its options.

Each course's one `link` material has `week = null` and a `url` instead of `content` — mapped to
`materials.week NULL`, `materials.url`, `materials.content NULL`, `size_bytes 0`.

---

## 3. Table-by-table mapping (insert order — parents first)

| # | Table | Rows | Columns written | Notes |
| --- | --- | --- | --- | --- |
| 1 | `settings` | 3 | `key`, `value` | `semester_start = 2026-10-26`, `semester_weeks = 13`, `semester_label = First Semester · 2026/2027` |
| 2 | `courses` | 7 | `code, title, summary, description, track, level, credits, accent, icon, position` | `level` 100, `credits` 3 (schema defaults), `position` 1–7 in the file order of the packs |
| 3 | `materials` | 43 | `course_id, title, description, kind, week, url, content, size_bytes, posted_by, created_at, published` | `posted_by = "Study group"`; `created_at` is the start of the material's teaching week (never in the future); `published = TRUE`; `access` **not set** → column default `public` (materials are open to everyone, as the announcement states). `file_id` stays NULL because no binary files exist. |
| 4 | `quizzes` | 7 | `course_id, title, description, week, mode, time_limit_minutes, published, created_at` | `mode` defaults to `practice` exactly where the pack omits it; DCIT 101 keeps `exam` |
| 5 | `questions` | 42 | `quiz_id, prompt, type, options::jsonb, correct::jsonb, explanation, points, position` | `position` = 0-based authored order |
| 6 | `announcements` | 1 | `title`, `body` | the authored "Welcome to Nexus Academics"; `course_id` NULL (site-wide) |
| 7 | `flashcards` | 15 | `course_id, front, back` | the authored 15 cards |

FK order is satisfied at every step: no child is inserted before its parent, and every parent id
is read back from the database rather than assumed.

### Optional structure stage (`--with-structure`, off by default)

| # | Table | Rows | Values | Where each value comes from |
| --- | --- | --- | --- | --- |
| 8 | `course_offerings` | 7 | `term_id = 1`, `section_label = A`, `campus = Legon`, `status = open` | term 1 is the existing **2026/2027 First Semester** (starts 2026-10-26, 13 weeks, `is_current`); section/campus/status are the column defaults |
| 9 | `curriculum_requirements` | 7 | `curriculum_id = 1`, `level_rank = 1`, `semester = 1`, `requirement` = `compulsory` for `core`, `elective` for `elective` | curriculum 1 is the existing **2026/2027 intake** of BSc Information Technology; `level_rank 1` is that programme's Level 100; `semester 1` follows the term name; `requirement` follows each pack's authored `track` |

Nothing in this stage invents courses, programmes or semesters — all of them already exist.
The only derived assumptions are `semester = 1` (from the term being named "First Semester") and
`level_rank = 1` (from the courses being Level 100). Both are printed in the plan output and can
be changed in `STRUCTURE_MAPPING` before approval.

---

## 4. Duplicate prevention (natural keys)

| Table | Matched on | Mechanism |
| --- | --- | --- |
| `courses` | `code` (UNIQUE) | `ON CONFLICT (code) DO NOTHING` |
| `materials` | `(course_id, title)` | `WHERE NOT EXISTS` (no unique constraint exists, so the check is explicit) |
| `quizzes` | `(course_id, title)` | `WHERE NOT EXISTS` |
| `questions` | `(quiz_id, position)` | `WHERE NOT EXISTS`, inside a quiz created by this run only |
| `settings` | `key` (PRIMARY KEY) | `ON CONFLICT (key) DO NOTHING` — an administrator's edited value wins |
| `announcements` | `title` | `WHERE NOT EXISTS` |
| `flashcards` | `(course_id, front)` | `WHERE NOT EXISTS` |
| `course_offerings` | `(course_id, term_id, section_label, campus)` (UNIQUE) | `WHERE NOT EXISTS` |
| `curriculum_requirements` | `(curriculum_id, course_id)` (UNIQUE) | `WHERE NOT EXISTS` |

---

## 5. Semester calendar

```
semester_start = 2026-10-26  (Monday, week 1)
semester_weeks = 13
semester_label = First Semester · 2026/2027
```

These three settings are the only semester state the app needs: every "week N" label in the
catalogue is computed from `semester_start`. The target database also already has an
`academic_terms` row for **2026/2027 · First Semester** starting the same date with 13 teaching
weeks, which is why the structure stage can attach offerings to `term_id = 1` without creating a
second, conflicting term.

---

## 6. Execution procedure (for after approval)

```bash
# 1. Review the plan — no connection is made
npm run seed:plan

# 2. Real dry run against the target: connects, seeds inside a transaction,
#    prints the counts, then ROLLBACKs. Nothing persists.
DATABASE_URL=… npm run seed:rehearse

# 3. The only writing modes (each needs the explicit confirmation variable)
SEED_CONFIRM=yes DATABASE_URL=… node scripts/seed-catalogue.mjs --execute
SEED_CONFIRM=yes DATABASE_URL=… node scripts/seed-catalogue.mjs --execute --with-structure

# 4. Undo exactly what that run created
SEED_CONFIRM=yes DATABASE_URL=… node scripts/seed-catalogue.mjs \
  --rollback=scripts/seed-runs/seed-<runId>.json
```

Every successful `--execute` writes `scripts/seed-runs/seed-<runId>.json` (git-ignored) holding
the run id, table counts, the exact ids inserted per table, the settings values written, and
everything skipped. That file is the rollback contract: `--rollback` deletes **only** those ids,
in reverse FK order, and skips any row that has since gained dependants (attempts on a quiz,
bookmarks or licences on a material, enrolments on an offering, or anything still pointing at a
course). Settings are removed only if their value is still exactly what the run wrote.

The sandbox this plan was prepared in has no outbound PostgreSQL route, so steps 2–4 must be run
from a machine that can reach the database (or from Vercel's environment). Step 1 has been run
here; its output is in §7.

---

## 7. Verification performed so far (no writes)

* `node scripts/seed-catalogue.mjs` prints the table in §2 and the totals above — matches the
  independent inventory of the packs.
* `node --check` clean; `npx tsc --noEmit` clean; `npm run build` clean; `npm test` 36/36 pass,
  including four tests that assert the seeder contains no `UPDATE`/`TRUNCATE`/`DROP`/`ALTER`,
  that every `INSERT` is duplicate-guarded, that `--execute` demands `SEED_CONFIRM=yes`, and
  that `DELETE` is reachable only through the manifest.
* Target schema read directly (read-only): column types/defaults, unique constraints and the
  existing structural rows quoted in §3 and §5.

## 8. Post-seed checks (run after approval)

```sql
select count(*) from courses;                    -- expect 7
select count(*) from materials;                  -- expect 43
select count(*) from quizzes;                    -- expect 7
select count(*) from questions;                  -- expect 42
select sum(points) from questions;               -- expect 55
select count(*) from materials where week is null; -- expect 7 (the link resources)
select count(*) from questions where type = 'multiple';  -- expect 7
select code, count(m.id) from courses c
  left join materials m on m.course_id = c.id group by code order by code;
-- re-run the seeder: every count must stay identical and every item must be reported "skipped"
```

## 9. Risks and deliberate omissions

* **No binaries are seeded.** The packs carry markdown/notes in `content` and external `url`s;
  there are no PDF/PPTX files to migrate, so `files`, `file_id` and blob storage stay empty.
* **`access` is left at its default `public`.** If any material should become `member`-only,
  that is an administrator decision after the seed, not part of it.
* **`published = TRUE` is written explicitly.** Leaving it to the default would do the same; it
  is explicit so the intent is visible in review.
* **Flashcards, announcement and the "Study group" byline** are reproduced verbatim from
  `scripts/seed.mjs`. They are authored content, not academic data.
* **The old `scripts/seed.mjs` has been removed** (approved as A5). It truncated tables and
  upserted rows; the create-only seeder replaces it. `npm run seed` now points at
  `scripts/seed-catalogue.mjs`. It remains recoverable from git history if ever needed.

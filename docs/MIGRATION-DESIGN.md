# Nexus Academics — University-Wide Database Migration Design

**Status: DESIGN FOR REVIEW — nothing in this document has been executed.**
Prepared for approval by Osborn Kobi Frimpong (Founder & Developer).

Production database: Supabase project `lreblnlicpiactqwgvle` (eu-west-2), currently
running the baseline schema (migrations 001 + 002) with **zero data rows** — so this
design can be applied before launch with no live-data risk, while still being written
as a safe, additive, reversible migration for any future state.

---

## 1. Design principles

1. **Additive first.** Every migration adds tables or nullable columns. No existing
   table, column or row is dropped, renamed or rewritten until a later cleanup
   release, after the new structures are verified in production.
2. **A course is not an offering.** `courses` stays the permanent catalogue;
   `course_offerings` represents a course taught in a specific term/section.
3. **Requirement status lives in the curriculum, not the course.** `courses.track`
   is retained but deprecated; programme-specific `curriculum_requirements` replace it.
4. **No invented academic facts.** Seeds cover only verifiable entities (University of
   Ghana, the existing IT catalogue, UGRC codes already in the catalogue). Everything
   else is created by administrators through the dashboard, with a `verified` flag.
5. **One central access decision.** A single `resolveAccess()` utility implements the
   PUBLIC / MEMBER / ENROLLED / LICENSED model for pages, APIs and downloads.

---

## 2. Proposed tables (D1, D2, D3)

### 2.1 Academic structure

```sql
-- Colleges, schools/faculties, institutes and departments as one self-referencing
-- tree: UG's real structure is College → School/Faculty → Department, which fixed
-- "colleges + departments" tables cannot represent.
CREATE TABLE academic_units (
  id          serial PRIMARY KEY,
  parent_id   integer REFERENCES academic_units(id) ON DELETE RESTRICT,
  kind        text NOT NULL CHECK (kind IN
                ('university','college','school','faculty','institute','department','unit')),
  name        text NOT NULL,
  slug        text NOT NULL UNIQUE,            -- e.g. 'college-of-humanities'
  description text NOT NULL DEFAULT '',
  verified    boolean NOT NULL DEFAULT false,  -- admin confirms against official sources
  position    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX academic_units_parent_idx ON academic_units (parent_id);

CREATE TABLE programmes (
  id            serial PRIMARY KEY,
  department_id integer NOT NULL REFERENCES academic_units(id) ON DELETE RESTRICT,
  name          text NOT NULL,                 -- 'BSc Information Technology'
  slug          text NOT NULL UNIQUE,
  degree_type   text NOT NULL DEFAULT 'undergraduate'
                CHECK (degree_type IN ('undergraduate','postgraduate','diploma','certificate')),
  duration_years integer,
  description   text NOT NULL DEFAULT '',
  published     boolean NOT NULL DEFAULT false,
  verified      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX programmes_department_idx ON programmes (department_id);

-- Level naming differs across programmes (Level 100 / Part I / Year 1 / MPhil Year 1),
-- so labels are per-programme, ordered by rank.
CREATE TABLE programme_levels (
  id           serial PRIMARY KEY,
  programme_id integer NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
  rank         integer NOT NULL,               -- 1, 2, 3 ...
  label        text NOT NULL,                  -- 'Level 100'
  UNIQUE (programme_id, rank)
);
```

### 2.2 Versioned curricula and programme-specific requirements

```sql
CREATE TABLE curricula (
  id                  serial PRIMARY KEY,
  programme_id        integer NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
  version_label       text NOT NULL,           -- '2026 intake'
  effective_from_year text NOT NULL,           -- '2026/2027'
  status              text NOT NULL DEFAULT 'draft'
                      CHECK (status IN ('draft','active','superseded')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (programme_id, version_label)
);

-- THE replacement for courses.track. A course can be compulsory in one
-- programme and elective in another, and change between curriculum versions
-- without touching students who entered under earlier requirements.
CREATE TABLE curriculum_requirements (
  id             serial PRIMARY KEY,
  curriculum_id  integer NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
  course_id      integer NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  requirement    text NOT NULL DEFAULT 'compulsory'
                 CHECK (requirement IN ('compulsory','elective','optional')),
  level_rank     integer NOT NULL DEFAULT 1,
  semester       integer,                      -- 1 or 2; NULL = either
  credits_override integer,                    -- NULL = use courses.credits
  elective_group text,                         -- 'UGRC English group' etc.
  min_group_credits integer,                   -- credits required from the group
  UNIQUE (curriculum_id, course_id)
);
CREATE INDEX curriculum_requirements_curriculum_idx ON curriculum_requirements (curriculum_id);
CREATE INDEX curriculum_requirements_course_idx ON curriculum_requirements (course_id);
```

### 2.3 Terms and course offerings

```sql
CREATE TABLE academic_terms (
  id            serial PRIMARY KEY,
  academic_year text NOT NULL,                 -- '2026/2027'
  name          text NOT NULL,                 -- 'First Semester'
  starts_on     date,
  ends_on       date,
  teaching_weeks integer NOT NULL DEFAULT 13,
  is_current    boolean NOT NULL DEFAULT false,
  UNIQUE (academic_year, name)
);

-- Concurrent offerings of one course: Section A/B, day/evening, campuses,
-- and different academic years never overwrite one another.
CREATE TABLE course_offerings (
  id             serial PRIMARY KEY,
  course_id      integer NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  term_id        integer NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  section_label  text NOT NULL DEFAULT 'A',
  campus         text NOT NULL DEFAULT 'Legon',
  lecturer_name  text NOT NULL DEFAULT '',     -- display only; verified by admins
  status         text NOT NULL DEFAULT 'open'
                 CHECK (status IN ('draft','open','closed','archived')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, term_id, section_label, campus)
);
CREATE INDEX course_offerings_course_idx ON course_offerings (course_id);
CREATE INDEX course_offerings_term_idx ON course_offerings (term_id);

CREATE TABLE offering_enrolments (
  id          serial PRIMARY KEY,
  offering_id integer NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,
  profile_id  integer NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (offering_id, profile_id)
);
CREATE INDEX offering_enrolments_profile_idx ON offering_enrolments (profile_id);

-- Offering-specific weekly schedule (NOT one global timetable).
CREATE TABLE offering_schedule (
  id          serial PRIMARY KEY,
  offering_id integer NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,
  day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  starts_at   time NOT NULL,
  ends_at     time NOT NULL,
  location    text NOT NULL DEFAULT '',
  kind        text NOT NULL DEFAULT 'lecture'
              CHECK (kind IN ('lecture','tutorial','lab','seminar'))
);
CREATE INDEX offering_schedule_offering_idx ON offering_schedule (offering_id);
```

### 2.4 Hybrid access (PUBLIC / MEMBER / ENROLLED / LICENSED)

```sql
-- Column added to materials (and usable by quizzes later):
ALTER TABLE materials ADD COLUMN access text NOT NULL DEFAULT 'public'
  CHECK (access IN ('public','member','enrolled','licensed'));
ALTER TABLE materials ADD COLUMN offering_id integer
  REFERENCES course_offerings(id) ON DELETE SET NULL;  -- NULL = course-level shared

CREATE TABLE licenses (
  id          serial PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE material_licenses (
  material_id integer NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  license_id  integer NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  PRIMARY KEY (material_id, license_id)
);

CREATE TABLE profile_licenses (
  id         serial PRIMARY KEY,
  profile_id integer NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  license_id integer NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  granted_by integer REFERENCES profiles(id) ON DELETE SET NULL,
  expires_at timestamptz,                      -- NULL = no expiry
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, license_id)
);
```

Access resolution (server-side only, in `src/lib/resolve-access.ts`):

| `materials.access` | Anonymous | Member | Enrolled in offering (or any offering of the course when `offering_id` is NULL) | Holds required licence |
|---|---|---|---|---|
| `public`   | ✅ read/download | ✅ | ✅ | ✅ |
| `member`   | 👁 visible, locked | ✅ | ✅ | ✅ |
| `enrolled` | 👁 visible, locked | 👁 locked | ✅ | — |
| `licensed` | 👁 visible, locked | 👁 locked | 👁 locked | ✅ |

Unpublished (`published = false`) stays invisible to everyone but staff —
**visibility and accessibility remain separate concepts.**

### 2.5 Roles, student academic identity, audit

```sql
-- Multiple administrators + moderators. The single-owner guarantee replaces
-- the current single-admin unique index.
-- profiles.role values: 'student' | 'moderator' | 'admin' | 'owner'
DROP INDEX profiles_one_admin_idx;
CREATE UNIQUE INDEX profiles_one_owner_idx ON profiles (role) WHERE role = 'owner';
ALTER TABLE profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('student','moderator','admin','owner'));

-- Student academic identity — all nullable, so every existing account keeps working.
ALTER TABLE profiles ADD COLUMN programme_id integer
  REFERENCES programmes(id) ON DELETE SET NULL;
ALTER TABLE profiles ADD COLUMN curriculum_id integer
  REFERENCES curricula(id) ON DELETE SET NULL;
ALTER TABLE profiles ADD COLUMN level_rank integer;
ALTER TABLE profiles ADD COLUMN entry_year text;        -- '2026/2027'

CREATE TABLE audit_log (
  id         bigserial PRIMARY KEY,
  actor_id   integer REFERENCES profiles(id) ON DELETE SET NULL,
  action     text NOT NULL,                   -- 'course.update', 'enrolment.delete'...
  entity     text NOT NULL,
  entity_id  text NOT NULL DEFAULT '',
  details    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id);
```

Offering-aware columns on existing feature tables (all nullable, additive):

```sql
ALTER TABLE quizzes       ADD COLUMN offering_id integer REFERENCES course_offerings(id) ON DELETE SET NULL;
ALTER TABLE assignments   ADD COLUMN offering_id integer REFERENCES course_offerings(id) ON DELETE SET NULL;
ALTER TABLE announcements ADD COLUMN offering_id integer REFERENCES course_offerings(id) ON DELETE SET NULL;
ALTER TABLE forum_threads ADD COLUMN offering_id integer REFERENCES course_offerings(id) ON DELETE SET NULL;
```

`NULL offering_id` = course-level (shared across offerings) — exactly the reusable
course-level resources required by the specification.

---

## 3. Migration sequence (D4)

Seven reviewable SQL files, applied in order. Each is additive; none drops data.

| # | File | Contents | Reversible by |
|---|---|---|---|
| 003 | `003_academic_structure.sql` | `academic_units`, `programmes`, `programme_levels`, `curricula`, `curriculum_requirements`, `academic_terms`, `course_offerings`, `offering_enrolments`, `offering_schedule` | `DROP TABLE` of the new tables (no existing table touched) |
| 004 | `004_access_and_licensing.sql` | `materials.access`, `materials.offering_id`, `licenses`, `material_licenses`, `profile_licenses` | `ALTER TABLE … DROP COLUMN`, `DROP TABLE` |
| 005 | `005_roles_and_identity.sql` | role check + one-owner index (promotes the existing admin to `owner` in the same transaction), profile academic columns, `audit_log` | restore `profiles_one_admin_idx`, demote owner → admin, drop columns |
| 006 | `006_offering_columns.sql` | `offering_id` columns on quizzes / assignments / announcements / forum_threads | drop columns |
| 007 | `007_backfill_it_programme.sql` | Data backfill (section 4) — plain `INSERT`s, tagged in `audit_log` | targeted `DELETE`s using the audit trail |

Execution procedure per environment:
1. Snapshot: `pg_dump` (Supabase: automatic daily backup + manual `pg_dump` before applying).
2. Apply 003–006 inside transactions (`BEGIN … COMMIT` per file).
3. Run verification queries (section 7 checklist).
4. Apply 007 backfill; verify counts.
5. Deploy application release that reads the new tables (release R2, section 6).

## 4. Data preservation and backfill (Part C, D5)

**Current production state (verified 2026-12-01): every table has 0 rows.** The design
below still handles populated databases (local installs, future re-runs) correctly.

| Existing data | Treatment |
|---|---|
| `profiles` | Untouched. New academic columns stay NULL until the student picks a programme. The single `admin` becomes `owner` (same person, same permissions + ability to appoint admins/moderators). |
| `courses` (IT catalogue: DCIT 101/103/105, STAT 111, ECON 101, UGRC 110/150) | Untouched. `track`/`level` kept as deprecated fallback columns until curriculum data is verified, then removed in a later cleanup release. |
| `enrolments` (course-level) | Kept as-is. Backfill creates one offering per course in the current term and copies each enrolment into `offering_enrolments`. The old table remains the "course interest" record until the offering model is verified, then is retired (not dropped) in cleanup. |
| `materials` | Untouched; `access='public'` default preserves today's behaviour exactly (everything published is public). `offering_id` stays NULL = course-level resource. |
| `quizzes`, `questions`, `attempts` | Untouched. Historical attempts keep their scores and profile links. |
| `course_progress`, `bookmarks`, forum, assignments, notifications, flashcards, presentations, study_sessions | Untouched. |

Backfill (007) creates, in this order:
1. `academic_units`: University of Ghana (root) → College of Basic and Applied
   Sciences → Department of Computer Science; plus a "University-wide requirements
   (UGRC)" unit. These are publicly verifiable facts; everything is still editable
   and flagged `verified=false` until the owner confirms.
2. `programmes`: "BSc Information Technology" under Computer Science (published).
3. `programme_levels`: Level 100–400 (ranks 1–4).
4. `curricula`: version "2026/2027 intake", status `active`.
5. `curriculum_requirements`: derived from the existing `courses.track` —
   `core` → `compulsory`, `elective` → `elective` (UGRC group, `min_group_credits`
   = 3) — preserving today's semantics exactly.
6. `academic_terms`: "First Semester 2026/2027" (matching the configured semester).
7. `course_offerings`: one Section A offering per catalogue course in that term.
8. `offering_enrolments`: copied from `enrolments`.

**Nothing is deleted or overwritten at any step.**

## 5. Rollback strategy (D6)

- Pre-migration `pg_dump` snapshot per environment (restorable in minutes at this size).
- 003–006 are pure DDL additions → rollback is dropping the new objects; existing
  tables were never altered destructively (only nullable columns added).
- 007 inserts are tagged in `audit_log` (`action='backfill.007'`) → rollback is a
  scripted `DELETE … WHERE id IN (audit trail)`.
- Application releases are decoupled (section 6): the currently deployed app keeps
  running against the migrated schema because every change is additive — so a bad
  app release rolls back on Vercel without touching the database.

## 6. Application compatibility (D7) and release plan

Because every schema change is additive, the **currently deployed application keeps
working unmodified after 003–007 run.** Route impact when the new code ships:

| Area | Impact |
|---|---|
| `/`, `/courses`, `/materials`, `/quizzes`, auth, admin APIs | No breaking change; queries gain optional joins. Homepage gains colleges/programmes sections with real aggregate counts. |
| `/courses/[code]` | Adds offerings list + "part of these programmes" (from `curriculum_requirements`); falls back to `track` label until requirements exist. |
| `/dashboard` | Adds programme selector; shows offering enrolments; existing course enrolments still displayed. |
| Enrol button | Enrols into the open offering of the current term (course-level enrol kept as fallback when no offering exists). |
| `resolveAccess()` | New central gate used by materials pages, `/api/files/[id]`, quiz access and previews; `access='public'` default means zero behaviour change for existing content. |
| Admin dashboard | New management pages: units, programmes, curricula, terms, offerings, licences, roles. Existing pages unchanged. |
| `courses.track` usage (course card, quiz page header, search filters) | Switched to requirement-based labels with `track` fallback; `track` column dropped only in a later cleanup migration after verification. |

Release order: **R1** = migrations 003–007 (DB only, app untouched) → **R2** = app
release using new tables → **R3** (later, separate approval) = cleanup
(retire `enrolments`, drop `track`, remove legacy session fallback).

## 7. Risks and mitigations (D9)

| Risk | Mitigation |
|---|---|
| Backfill mislabels requirement status | Derived 1:1 from existing `track` values; `track` kept for comparison; owner review screen before `verified=true`. |
| Dual enrolment sources (course vs offering) diverge | R2 writes only `offering_enrolments`; old table becomes read-only fallback; retirement in R3 only after counts reconcile. |
| Unverified academic data goes public | `verified` + `published` flags default false for new units/programmes; public catalogue filters on `published=true`. |
| One-owner index migration races with admin creation | 005 swaps indexes and promotes the admin inside one transaction. |
| Query cost on homepage aggregates | Counted via indexed aggregate queries, cached with tag-based invalidation on admin publish actions; personalised strip loads separately so public homepage never blocks on it. |
| Free-tier Supabase limits (500 MB DB) | bytea file storage counts against this; move large files to Supabase Storage (private bucket, signed URLs) as part of R2 — see security report. |

## 8. Staged testing plan (D10)

1. **Unit (CI, no DB):** requirement resolution (compulsory/elective per curriculum version), `resolveAccess()` decision table (all 4 access levels × 4 viewer states), term/week maths.
2. **Migration rehearsal:** apply 003–007 to a disposable database (CI Postgres service container — already configured in `.github/workflows/ci.yml`) seeded with representative data; assert row counts and FK integrity before/after.
3. **Route tests (CI with Postgres):** register → choose programme → enrol in offering → locked `enrolled` material returns 403 for a non-enrolled member and 200 for the enrolled student; unpublished stays 404 for everyone but staff.
4. **Preview deployment:** Vercel preview on this branch against a Supabase branch/staging schema; manual pass of the 20 acceptance checks (public browse, search, register, login, dashboard, enrol, locked visibility, protected download, quiz sit, admin pages, mobile layout, direct route navigation, AI-unconfigured message, logged-out incognito access).
5. **Production:** snapshot → apply R1 → verify → deploy R2 → smoke test → monitor `/api/health` and error logs; R3 only after sign-off.

---

*This document is design only. Per instruction, the university-wide migration will not
be executed until the owner approves this plan.*

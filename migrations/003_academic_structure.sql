-- 003: University-wide academic structure (additive — no existing object modified).
-- Units tree, programmes, levels, versioned curricula, programme-specific
-- requirements, academic terms, course offerings, offering enrolments, schedules.
-- See docs/MIGRATION-DESIGN.md §2.1–2.3.

BEGIN;

-- Colleges, schools/faculties, institutes and departments as one
-- self-referencing tree (UG: College → School/Faculty → Department).
CREATE TABLE IF NOT EXISTS academic_units (
    id          serial PRIMARY KEY,
    parent_id   integer REFERENCES academic_units(id) ON DELETE RESTRICT,
    kind        text NOT NULL CHECK (kind IN
                  ('university','college','school','faculty','institute','department','unit')),
    name        text NOT NULL,
    slug        text NOT NULL UNIQUE,
    description text NOT NULL DEFAULT '',
    verified    boolean NOT NULL DEFAULT false,
    position    integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS academic_units_parent_idx ON academic_units (parent_id);

CREATE TABLE IF NOT EXISTS programmes (
    id             serial PRIMARY KEY,
    department_id  integer NOT NULL REFERENCES academic_units(id) ON DELETE RESTRICT,
    name           text NOT NULL,
    slug           text NOT NULL UNIQUE,
    degree_type    text NOT NULL DEFAULT 'undergraduate'
                   CHECK (degree_type IN ('undergraduate','postgraduate','diploma','certificate')),
    duration_years integer,
    description    text NOT NULL DEFAULT '',
    published      boolean NOT NULL DEFAULT false,
    verified       boolean NOT NULL DEFAULT false,
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS programmes_department_idx ON programmes (department_id);

-- Level labels are per-programme (Level 100 / Part I / MPhil Year 1), ordered by rank.
CREATE TABLE IF NOT EXISTS programme_levels (
    id           serial PRIMARY KEY,
    programme_id integer NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
    rank         integer NOT NULL,
    label        text NOT NULL,
    UNIQUE (programme_id, rank)
);

CREATE TABLE IF NOT EXISTS curricula (
    id                  serial PRIMARY KEY,
    programme_id        integer NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
    version_label       text NOT NULL,
    effective_from_year text NOT NULL,
    status              text NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','active','superseded')),
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (programme_id, version_label)
);

-- Compulsory/elective lives HERE, per programme curriculum — not on the course.
CREATE TABLE IF NOT EXISTS curriculum_requirements (
    id                serial PRIMARY KEY,
    curriculum_id     integer NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
    course_id         integer NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    requirement       text NOT NULL DEFAULT 'compulsory'
                      CHECK (requirement IN ('compulsory','elective','optional')),
    level_rank        integer NOT NULL DEFAULT 1,
    semester          integer,
    credits_override  integer,
    elective_group    text,
    min_group_credits integer,
    UNIQUE (curriculum_id, course_id)
);
CREATE INDEX IF NOT EXISTS curriculum_requirements_curriculum_idx
    ON curriculum_requirements (curriculum_id);
CREATE INDEX IF NOT EXISTS curriculum_requirements_course_idx
    ON curriculum_requirements (course_id);

CREATE TABLE IF NOT EXISTS academic_terms (
    id             serial PRIMARY KEY,
    academic_year  text NOT NULL,
    name           text NOT NULL,
    starts_on      date,
    ends_on        date,
    teaching_weeks integer NOT NULL DEFAULT 13,
    is_current     boolean NOT NULL DEFAULT false,
    UNIQUE (academic_year, name)
);

-- A course taught in a specific term/section/campus. Course ≠ offering.
CREATE TABLE IF NOT EXISTS course_offerings (
    id            serial PRIMARY KEY,
    course_id     integer NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    term_id       integer NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
    section_label text NOT NULL DEFAULT 'A',
    campus        text NOT NULL DEFAULT 'Legon',
    lecturer_name text NOT NULL DEFAULT '',
    status        text NOT NULL DEFAULT 'open'
                  CHECK (status IN ('draft','open','closed','archived')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (course_id, term_id, section_label, campus)
);
CREATE INDEX IF NOT EXISTS course_offerings_course_idx ON course_offerings (course_id);
CREATE INDEX IF NOT EXISTS course_offerings_term_idx ON course_offerings (term_id);

CREATE TABLE IF NOT EXISTS offering_enrolments (
    id          serial PRIMARY KEY,
    offering_id integer NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,
    profile_id  integer NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (offering_id, profile_id)
);
CREATE INDEX IF NOT EXISTS offering_enrolments_profile_idx
    ON offering_enrolments (profile_id);

-- Weekly timetable is offering-specific, never global.
CREATE TABLE IF NOT EXISTS offering_schedule (
    id          serial PRIMARY KEY,
    offering_id integer NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,
    day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
    starts_at   time NOT NULL,
    ends_at     time NOT NULL,
    location    text NOT NULL DEFAULT '',
    kind        text NOT NULL DEFAULT 'lecture'
                CHECK (kind IN ('lecture','tutorial','lab','seminar'))
);
CREATE INDEX IF NOT EXISTS offering_schedule_offering_idx
    ON offering_schedule (offering_id);

COMMIT;

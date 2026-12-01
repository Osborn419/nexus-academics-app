-- Original Nexus Academics database schema — reconstructed from the live catalogue
-- ---------------------------------------------------------------------------
-- Source: the Neon database behind the legacy Vercel project's DATABASE_URL
-- (project winter-scene-33768626), read on 2026-12-01 through a read-only
-- session (REPEATABLE READ READ ONLY, rolled back).
--
-- Reviewed: every table below was EMPTY at the time of reading (0 rows in all
-- 10 tables). Nothing was exported, and no row contents exist to export.
--
-- Why this file exists: this schema does not appear in any commit of either
-- repository. It came from an earlier local draft of the app (the `users` /
-- `quiz_attempts` era) that was pushed to Neon with `drizzle-kit push` and
-- never committed. It is the only surviving artifact of that draft, so it is
-- preserved here verbatim from the catalogue (columns, types, defaults,
-- constraints, indexes and sequences), not reconstructed from memory.
--
-- Not restorable from this file: sequence current values (all tables were
-- empty, so every sequence sat at its start value).
-- ---------------------------------------------------------------------------

CREATE TABLE announcements (
  id         integer NOT NULL DEFAULT nextval('announcements_id_seq'::regclass),
  title      text NOT NULL,
  body       text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
);

CREATE TABLE courses (
  id          integer NOT NULL DEFAULT nextval('courses_id_seq'::regclass),
  code        text NOT NULL,
  title       text NOT NULL,
  description text NOT NULL,
  track       text NOT NULL,
  credits     integer NOT NULL DEFAULT 3,
  created_at  timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE (code)
);

CREATE TABLE users (
  id            integer NOT NULL DEFAULT nextval('users_id_seq'::regclass),
  email         text NOT NULL,
  password_hash text NOT NULL,
  full_name     text NOT NULL,
  role          text NOT NULL DEFAULT 'student'::text,
  index_number  text,
  level         integer DEFAULT 100,
  created_at    timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE (email)
);

CREATE TABLE materials (
  id           integer NOT NULL DEFAULT nextval('materials_id_seq'::regclass),
  course_id    integer NOT NULL,
  title        text NOT NULL,
  description  text,
  file_url     text NOT NULL,
  file_type    text NOT NULL,
  file_size    integer NOT NULL,
  week_number  integer NOT NULL,
  is_published boolean NOT NULL DEFAULT true,
  created_at   timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
);

CREATE TABLE quizzes (
  id                  integer NOT NULL DEFAULT nextval('quizzes_id_seq'::regclass),
  course_id           integer NOT NULL,
  title               text NOT NULL,
  description         text,
  time_limit_minutes  integer NOT NULL DEFAULT 30,
  week                integer NOT NULL,
  published           boolean NOT NULL DEFAULT false,
  is_formal           boolean NOT NULL DEFAULT false,
  created_at          timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
);

CREATE TABLE questions (
  id             integer NOT NULL DEFAULT nextval('questions_id_seq'::regclass),
  quiz_id        integer NOT NULL,
  question_text  text NOT NULL,
  options        jsonb NOT NULL,
  correct_answer integer NOT NULL,
  explanation    text,
  PRIMARY KEY (id),
  FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
);

CREATE TABLE quiz_attempts (
  id               integer NOT NULL DEFAULT nextval('quiz_attempts_id_seq'::regclass),
  user_id          integer NOT NULL,
  quiz_id          integer NOT NULL,
  score            integer NOT NULL,
  total_questions  integer NOT NULL,
  answers          jsonb NOT NULL,
  completed_at     timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE forum_posts (
  id         integer NOT NULL DEFAULT nextval('forum_posts_id_seq'::regclass),
  user_id    integer NOT NULL,
  course_id  integer,
  title      text NOT NULL,
  content    text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE forum_replies (
  id         integer NOT NULL DEFAULT nextval('forum_replies_id_seq'::regclass),
  post_id    integer NOT NULL,
  user_id    integer NOT NULL,
  content    text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (post_id) REFERENCES forum_posts(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE semester_config (
  id           integer NOT NULL DEFAULT nextval('semester_config_id_seq'::regclass),
  start_date   timestamp with time zone NOT NULL,
  total_weeks  integer NOT NULL DEFAULT 13,
  current_week integer NOT NULL DEFAULT 5,
  PRIMARY KEY (id)
);

-- Indexes observed in the live catalogue (non-constraint indexes only)
CREATE INDEX idx_materials_course_id    ON public.materials    USING btree (course_id);
CREATE INDEX idx_quizzes_course_id      ON public.quizzes      USING btree (course_id);
CREATE INDEX idx_questions_quiz_id      ON public.questions    USING btree (quiz_id);
CREATE INDEX idx_quiz_attempts_user     ON public.quiz_attempts USING btree (user_id);
CREATE INDEX idx_forum_posts_course     ON public.forum_posts  USING btree (course_id);

-- Sequences observed (all at their start value; no rows were ever inserted)
--   announcements_id_seq, courses_id_seq, forum_posts_id_seq, forum_replies_id_seq,
--   materials_id_seq, questions_id_seq, quiz_attempts_id_seq, quizzes_id_seq,
--   semester_config_id_seq, users_id_seq

-- Extensions installed: plpgsql only.
-- Migration metadata: none. `drizzle.__drizzle_migrations` did not exist, which
-- confirms `drizzle-kit push` was used rather than versioned migrations.

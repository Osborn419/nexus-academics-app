-- 006: Optional offering scoping for existing feature tables.
-- NULL offering_id = course-level (shared across all offerings) — this keeps
-- every existing row's behaviour unchanged. Additive only.
-- See docs/MIGRATION-DESIGN.md §2.5.

BEGIN;

ALTER TABLE quizzes
    ADD COLUMN IF NOT EXISTS offering_id integer
    REFERENCES course_offerings(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS quizzes_offering_idx ON quizzes (offering_id);

ALTER TABLE assignments
    ADD COLUMN IF NOT EXISTS offering_id integer
    REFERENCES course_offerings(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS assignments_offering_idx ON assignments (offering_id);

ALTER TABLE announcements
    ADD COLUMN IF NOT EXISTS offering_id integer
    REFERENCES course_offerings(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS announcements_offering_idx ON announcements (offering_id);

ALTER TABLE forum_threads
    ADD COLUMN IF NOT EXISTS offering_id integer
    REFERENCES course_offerings(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS forum_threads_offering_idx ON forum_threads (offering_id);

COMMIT;

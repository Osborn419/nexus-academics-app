-- 004: Hybrid resource access (public / member / enrolled / licensed) and licences.
-- Additive: new nullable/defaulted columns + new tables. Default 'public'
-- preserves today's behaviour for every existing material exactly.
-- See docs/MIGRATION-DESIGN.md §2.4.

BEGIN;

ALTER TABLE materials
    ADD COLUMN IF NOT EXISTS access text NOT NULL DEFAULT 'public';
ALTER TABLE materials
    ADD CONSTRAINT materials_access_check
    CHECK (access IN ('public','member','enrolled','licensed'));

-- NULL = course-level resource shared by all offerings of the course.
ALTER TABLE materials
    ADD COLUMN IF NOT EXISTS offering_id integer
    REFERENCES course_offerings(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS materials_offering_idx ON materials (offering_id);

CREATE TABLE IF NOT EXISTS licenses (
    id          serial PRIMARY KEY,
    name        text NOT NULL UNIQUE,
    description text NOT NULL DEFAULT '',
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS material_licenses (
    material_id integer NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
    license_id  integer NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
    PRIMARY KEY (material_id, license_id)
);

CREATE TABLE IF NOT EXISTS profile_licenses (
    id         serial PRIMARY KEY,
    profile_id integer NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    license_id integer NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
    granted_by integer REFERENCES profiles(id) ON DELETE SET NULL,
    expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (profile_id, license_id)
);
CREATE INDEX IF NOT EXISTS profile_licenses_profile_idx
    ON profile_licenses (profile_id);

COMMIT;

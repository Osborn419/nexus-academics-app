-- 005: Multi-admin role model with a single OWNER, student academic identity,
-- and an audit log. All in one transaction so the index swap and the
-- admin → owner promotion cannot race with account creation.
-- Roles: 'student' | 'moderator' | 'admin' | 'owner'.
-- See docs/MIGRATION-DESIGN.md §2.5.

BEGIN;

-- The current single 'admin' (if any) becomes the 'owner' — same person,
-- same permissions, plus the right to appoint additional admins/moderators.
UPDATE profiles SET role = 'owner' WHERE role = 'admin';

-- Replace the one-admin guarantee with a one-owner guarantee; multiple
-- 'admin' and 'moderator' accounts are now allowed.
DROP INDEX IF EXISTS profiles_one_admin_idx;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_one_owner_idx
    ON profiles (role) WHERE role = 'owner';

ALTER TABLE profiles
    ADD CONSTRAINT profiles_role_check
    CHECK (role IN ('student','moderator','admin','owner'));

-- Student academic identity — all nullable so every existing account keeps working.
ALTER TABLE profiles
    ADD COLUMN IF NOT EXISTS programme_id integer
    REFERENCES programmes(id) ON DELETE SET NULL;
ALTER TABLE profiles
    ADD COLUMN IF NOT EXISTS curriculum_id integer
    REFERENCES curricula(id) ON DELETE SET NULL;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS level_rank integer;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS entry_year text;

CREATE TABLE IF NOT EXISTS audit_log (
    id         bigserial PRIMARY KEY,
    actor_id   integer REFERENCES profiles(id) ON DELETE SET NULL,
    action     text NOT NULL,
    entity     text NOT NULL,
    entity_id  text NOT NULL DEFAULT '',
    details    jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log (entity, entity_id);

COMMIT;

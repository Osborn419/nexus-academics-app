-- 007: Backfill the existing IT programme into the new academic structure.
-- Pure INSERTs — nothing is deleted or overwritten. Idempotent: every insert
-- is guarded by ON CONFLICT DO NOTHING or NOT EXISTS, so re-running is safe.
-- Course-derived rows (requirements, offerings, offering enrolments) are
-- INSERT…SELECT from live tables, so this works on an empty catalogue too.
-- See docs/MIGRATION-DESIGN.md §4.

BEGIN;

-- 1. Academic units (publicly verifiable structure; editable; verified=false
--    until the owner confirms against official sources).
INSERT INTO academic_units (parent_id, kind, name, slug, description)
VALUES (NULL, 'university', 'University of Ghana', 'university-of-ghana', '')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO academic_units (parent_id, kind, name, slug, description)
SELECT u.id, 'college', 'College of Basic and Applied Sciences',
       'college-of-basic-and-applied-sciences', ''
FROM academic_units u WHERE u.slug = 'university-of-ghana'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO academic_units (parent_id, kind, name, slug, description)
SELECT c.id, 'department', 'Department of Computer Science',
       'department-of-computer-science', ''
FROM academic_units c WHERE c.slug = 'college-of-basic-and-applied-sciences'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO academic_units (parent_id, kind, name, slug, description)
SELECT u.id, 'unit', 'University-wide requirements (UGRC)', 'ugrc',
       'General university requirement courses taken across all programmes.'
FROM academic_units u WHERE u.slug = 'university-of-ghana'
ON CONFLICT (slug) DO NOTHING;

-- 2. Programme: BSc Information Technology under Computer Science.
INSERT INTO programmes (department_id, name, slug, degree_type, duration_years,
                        description, published)
SELECT d.id, 'BSc Information Technology', 'bsc-information-technology',
       'undergraduate', 4,
       'Four-year undergraduate programme in Information Technology.', true
FROM academic_units d WHERE d.slug = 'department-of-computer-science'
ON CONFLICT (slug) DO NOTHING;

-- 3. Levels 100–400 (ranks 1–4).
INSERT INTO programme_levels (programme_id, rank, label)
SELECT p.id, r.rank, 'Level ' || (r.rank * 100)
FROM programmes p, (VALUES (1), (2), (3), (4)) AS r(rank)
WHERE p.slug = 'bsc-information-technology'
ON CONFLICT (programme_id, rank) DO NOTHING;

-- 4. Active curriculum version for the current intake.
INSERT INTO curricula (programme_id, version_label, effective_from_year, status)
SELECT p.id, '2026/2027 intake', '2026/2027', 'active'
FROM programmes p WHERE p.slug = 'bsc-information-technology'
ON CONFLICT (programme_id, version_label) DO NOTHING;

-- 5. Curriculum requirements derived 1:1 from the legacy courses.track column:
--    'core' → compulsory; 'elective' → elective (UGRC group, 3 credits required).
INSERT INTO curriculum_requirements
    (curriculum_id, course_id, requirement, level_rank, semester,
     elective_group, min_group_credits)
SELECT cu.id,
       c.id,
       CASE WHEN c.track = 'elective' THEN 'elective' ELSE 'compulsory' END,
       GREATEST(1, c.level / 100),
       1,
       CASE WHEN c.track = 'elective' THEN 'UGRC elective group' END,
       CASE WHEN c.track = 'elective' THEN 3 END
FROM courses c
JOIN curricula cu ON cu.version_label = '2026/2027 intake'
JOIN programmes p ON p.id = cu.programme_id
    AND p.slug = 'bsc-information-technology'
ON CONFLICT (curriculum_id, course_id) DO NOTHING;

-- 6. Current academic term (matches src/lib/semester.ts DEFAULT_SEMESTER).
INSERT INTO academic_terms (academic_year, name, starts_on, ends_on,
                            teaching_weeks, is_current)
VALUES ('2026/2027', 'First Semester', DATE '2026-10-26', DATE '2027-01-24', 13, true)
ON CONFLICT (academic_year, name) DO NOTHING;

-- 7. One Section A offering per catalogue course in the current term.
INSERT INTO course_offerings (course_id, term_id, section_label, campus, status)
SELECT c.id, t.id, 'A', 'Legon', 'open'
FROM courses c
JOIN academic_terms t
    ON t.academic_year = '2026/2027' AND t.name = 'First Semester'
ON CONFLICT (course_id, term_id, section_label, campus) DO NOTHING;

-- 8. Copy existing course-level enrolments into offering enrolments.
--    The legacy enrolments table is kept untouched as the fallback record.
INSERT INTO offering_enrolments (offering_id, profile_id, created_at)
SELECT o.id, e.profile_id, e.created_at
FROM enrolments e
JOIN academic_terms t
    ON t.academic_year = '2026/2027' AND t.name = 'First Semester'
JOIN course_offerings o
    ON o.course_id = e.course_id AND o.term_id = t.id
   AND o.section_label = 'A' AND o.campus = 'Legon'
ON CONFLICT (offering_id, profile_id) DO NOTHING;

-- 9. Audit trail for rollback targeting.
INSERT INTO audit_log (actor_id, action, entity, entity_id, details)
VALUES (NULL, 'backfill.007', 'migration', '007',
        jsonb_build_object('description',
            'Backfilled IT programme structure, 2026/2027 First Semester term, per-course Section A offerings and offering enrolments.'));

COMMIT;

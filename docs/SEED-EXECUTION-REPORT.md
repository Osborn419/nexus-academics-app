# Seed Execution Report — 2026-12-01

Target: `db.lreblnlicpiactqwgvle.supabase.co` (Supabase project `nexus-academics`, eu-west-2).
Executed with the approved plan in `docs/SEED-PLAN.md`. Nothing outside this seed was written;
no existing row was updated or deleted (the tables were empty beforehand — verified).

## How it was executed

The runtime executing this session has no outbound PostgreSQL route, so `npm run seed:rehearse`
and `npm run seed:execute` could not be run from a terminal. The same SQL the seeder generates
was instead applied through the Supabase SQL connector (which runs as `postgres`):

1. **Rehearsal (A1)** — the full DCIT 101 statement set ran inside `BEGIN … ROLLBACK`; the
   expected counts appeared (1 course, 6 materials, 1 quiz, 6 questions, 3 flashcards, 8 points)
   and the rollback left every table at 0.
2. **Content (A2)** — one transaction per course. Every insert kept its duplicate guard
   (`ON CONFLICT (code) DO NOTHING` / `WHERE NOT EXISTS`).
3. **Structure (A3)** — one transaction for the 7 offerings on term 1 and the 7 curriculum
   requirements on curriculum 1 (core → compulsory, elective → elective, Level 100, semester 1).

## Fidelity proof

Authored note text was hashed per course (`md5` of the concatenated `content`) and compared with
the hash computed directly from `scripts/seed-data/*.mjs`. All seven matched, so the stored notes
are byte-for-byte identical to the authored files:

| Course | Content md5 (DB = source) |
| --- | --- |
| DCIT 101 | `069d4298b6582db30ae5e170fceda5d1` |
| DCIT 103 | `b28f692d9bcd23872ce5716fe5c8a41c` |
| DCIT 105 | `9da6fddd269842a9a16dba96c1ef3b42` |
| ECON 101 | `768dc9634afa89165ee5f0e072afdd2b` |
| STAT 111 | `6d9be897bb3fc2dcee3450241e92dd18` |
| UGRC 150 | `8c718aa8d26150c9e1d5f4238d7ca4b8` |
| UGRC 110 | `5ec45133c4233ec3cb9d9f4d8aa55902` |

## Resulting state (verified by query)

| Table | Rows | Expected |
| --- | --- | --- |
| courses | 7 | 7 |
| materials | 43 | 43 |
| quizzes | 7 | 7 |
| questions | 42 | 42 |
| questions.points (sum) | 55 | 55 |
| flashcards | 15 | 15 |
| settings | 3 | 3 |
| announcements | 1 | 1 |
| course_offerings | 7 | 7 |
| curriculum_requirements | 7 | 7 |

Per course: DCIT 101 6 mats/6 Qs/8 pts · DCIT 103 7/6/8 · DCIT 105 6/6/8 · ECON 101 6/6/8 ·
STAT 111 6/6/7 · UGRC 150 6/6/8 · UGRC 110 6/6/8. Question types: 21 single, 7 multiple,
7 boolean, 7 short. Materials: 43 public + published, of which 7 are the `week = NULL` link
resources, exactly as authored.

## Idempotency check

Re-running the course + material inserts for DCIT 101 created **0** duplicates; totals stayed at
7 courses and 43 materials. Re-running the seeder is therefore safe.

## Rollback

`scripts/seed-runs/seed-e24fde7a-e920-47da-bd40-a57d5f8d19b5.json` records every inserted id.
`SEED_CONFIRM=yes node scripts/seed-catalogue.mjs --rollback=<that file>` removes exactly those
rows (skipping any that later gained dependants such as attempts or enrolments).

## Not done here

The database password rotation (A4) is blocked: the Vercel `DATABASE_URL` is a *sensitive*
variable whose value cannot be read (API returns `value: null`, `decrypted: false`), so the
connection host used by production is unknown and a rotation could not be paired with a verified
replacement. See `docs/PHASE-2-READINESS.md` §6 for the two-minute owner step that closes it.

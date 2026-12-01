# Deploy runbook: moving production to the Supabase database

This is the plan for the one production change that remains: pointing the live site at the
Supabase project that holds the verified seed, instead of the empty Neon database it reads today.

Nothing here has been executed. It is the ordered procedure, how to verify each step, and how to
get back.

## Preconditions

| # | Condition | Status |
| --- | --- | --- |
| 1 | Seed verified in Supabase (7 courses / 43 materials / 7 quizzes / 42 questions, hashes match) | done |
| 2 | Schema parity: 37/37 tables, 267/267 columns, no drift | done |
| 3 | Code verifies the pooler TLS against the published root CA | PR #2 (`86e12f2`) |
| 4 | `DATABASE_URL` holds a working Supabase transaction-pooler URI | **owner step** |

Step 4 is the only blocker. Until it is done, `DATABASE_URL` names a role that no longer exists.

## Order of operations

1. **Rotate** — Supabase dashboard → Project Settings → Database → Reset database password.
   The exposed password stops working immediately; nothing else changes.
2. **Copy the pooler URI** — Dashboard → Connect → Transaction pooler (port 6543, host
   `aws-*.pooler.supabase.com`, user `postgres.<project-ref>`). Not the direct host: it is
   IPv6-only and unreachable from Vercel.
3. **Set the variable** — Vercel → project → Settings → Environment Variables → `DATABASE_URL`
   (production **and** preview) → paste → save. TLS parameters are unnecessary and are stripped
   by the app either way.
4. **Prove it on a preview before touching production.** Push any commit to this branch and let
   the preview build finish, or promote an existing preview. Open it and check that `/courses`
   lists 7 courses. A preview build cannot affect the live site.
5. **Only then merge PR #2** (squash). The merge to `main` is what produces the production
   deployment, which is why the variable must be correct *before* this step.
6. **Verify production** — `https://nexus-academics-app.vercel.app/courses` shows 7 courses;
   sign-in and `/admin` still work; `/api/health` returns `{"ok":true}`.

## Verification checklist

- [ ] `/courses` lists exactly 7 courses with their codes (DCIT 101, DCIT 103, DCIT 105, ECON 101, STAT 111, UGRC 110, UGRC 150)
- [ ] A course page opens and shows its materials (6 or 7 per course)
- [ ] `/quizzes` lists 7 quizzes; a quiz starts and shows questions
- [ ] `/admin` is reachable for the owner account
- [ ] No `self-signed certificate` / `password authentication failed` text in the function logs

## Rollback

| Situation | Action | Time |
| --- | --- | --- |
| Production deploy is broken after merge | Vercel → Deployments → the previous production deployment → **Rollback**. It keeps the environment it was built with, so the site returns to its last known state | seconds |
| The TLS change itself is suspected | `git revert 86e12f2` on `main`, redeploy | ~2 min build |
| The new `DATABASE_URL` is wrong | Fix the value in Vercel and redeploy. The old Neon URI cannot be restored from Vercel (sensitive, write-only); it lives in the Neon dashboard | ~2 min build |

Rollback is cheap because this change touches only connection setup: no schema change, no data
migration, no seed run.

## Things not to do

- **Do not run `npm run seed:catalogue`.** The data is already there and verified; the seeder is
  create-only, but there is nothing to add.
- **Do not run `npm run db:push` against production** unless a schema change is intended. If you
  ever must, use the session/direct connection rather than the transaction pooler, or append
  `?pgbouncer=true` so drizzle-kit avoids prepared statements.
- **Do not delete the Neon database** in the same step. Leave it alone until the Supabase
  deployment has been stable for a while; it costs nothing to keep.
- **Do not paste the new password or URI into a chat, ticket or commit.** Set it in Vercel only.

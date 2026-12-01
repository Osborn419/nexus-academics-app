# First-Deployment Smoke Test

Run top to bottom on the production URL immediately after the first successful
deployment. Needs: an incognito browser window, one throwaway student email, the
owner email + `ADMIN_SETUP_TOKEN`. Expected time: ~20 minutes.

Record PASS/FAIL for every row. Any FAIL in rows marked ⛔ = roll back the
deployment (Vercel → Instant Rollback) and investigate before continuing.

## A. Anonymous visitor (incognito)

| # | Step | Expected |
|---|---|---|
| A1 ⛔ | Open `/` | Homepage renders: hero, stats (real counts), "Explore the university" section. No 500, no raw error text. |
| A2 | Open `/programmes` | Directory renders (UG → CBAS → Computer Science → BSc IT after backfill); search box works for "information" | 
| A3 | Open `/courses` and a course page | Course list and detail render; offerings/programme sections appear when data exists. |
| A4 | Open `/materials` | Library renders. Materials with `member`/`enrolled` access show a lock badge instead of View/Download. |
| A5 ⛔ | Click a **public** material → Open/Download | File streams correctly with the right filename and type. |
| A6 ⛔ | Copy the `/api/files/<id>` URL of a **member/enrolled** material into the incognito window | **401/403 text response — not the file.** |
| A7 | Open `/dashboard` directly | Redirected to `/login` — no personal data leaks. |

## B. Registration & login

| # | Step | Expected |
|---|---|---|
| B1 ⛔ | Register a new student account | Account created, redirected to dashboard. |
| B2 | Log out, log back in | Works. |
| B3 | Log in with a WRONG password 11× quickly | First attempts return "invalid credentials"; soon a **429 "try again later"** appears (rate limiting live). |
| B4 | (If data was migrated) log in with a MIGRATED student account's real password | Works — password hashes survived the move. |

## C. Student flows (as the new student)

| # | Step | Expected |
|---|---|---|
| C1 | Dashboard → choose programme (BSc IT, level, entry year) → Save | Saved; card shows programme + level after refresh. |
| C2 ⛔ | Course page → Enrol | Button flips to Enrolled; dashboard shows the course, and the section appears under "My sections this term" when an open offering exists. |
| C3 ⛔ | Open an **enrolled-only** material of that course | Now accessible (was locked in A4). Its `/api/files/<id>` URL works in THIS browser and still fails in incognito (re-check A6). |
| C4 | Sit a practice quiz | Questions load, submission returns a score, attempt appears in dashboard history. |
| C5 | Bookmark a material; check `/weeks`, `/forum` | All render without errors. |

## D. Owner setup & administration

| # | Step | Expected |
|---|---|---|
| D1 ⛔ | (Fresh DB only) `/setup` with owner email + `ADMIN_SETUP_TOKEN` | Owner account created, redirected to `/admin`. Re-running `/setup` afterwards returns "administrator already exists". |
| D2 ⛔ | (Migrated DB) log in with the old admin credentials | Lands with full admin access (role is now `owner`); admin button visible in header. |
| D3 | `/admin/university` | Console renders: units, programmes, curricula, terms, offerings, licences, staff list. |
| D4 | Create a test offering (existing course, current term, Section B) → delete it | Both succeed; status dropdown works. |
| D5 | Materials → Edit → set a material to **member** | Incognito listing now shows it locked (A4 behaviour); signed-in student can open it. Set it back. |
| D6 | Students page → (owner) change the throwaway account's role to moderator and back | Role chip updates. Non-owner admins see roles read-only. |
| D7 | Upload a small test material (PDF) → verify view/download → delete it | Full upload pipeline works against the new DB. |

## E. After the pass

1. Delete the throwaway student account (admin → Students).
2. Record results next to this checklist in the PR or a doc.
3. Only then: announce the site / share the URL with students.

## Out of scope here

Load testing, email delivery (no SMTP configured), offline/PWA behaviour on
poor connections, and the AI assistant (needs its API key; the UI must show its
"not configured" message rather than an error).

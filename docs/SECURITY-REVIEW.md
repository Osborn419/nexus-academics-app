# Security Review — Phase 2

Reviewed 2026-12-01 against branch `arena/f72a93e3-nexus-academics-app`.
This is a read-only review plus two contained fixes. Nothing was deployed, no credential was
rotated, no database row was written.

Labels used below: **CONFIRMED** = read in the code or observed on a running server;
**INFERRED** = reasoned from code/configuration but not exercised end-to-end.

---

## 1. The exposed Supabase password (status: open, must be closed before production)

| Item | Status |
| --- | --- |
| Secret was published in a repository/deployment artefact earlier in the project | **CONFIRMED** — treat the database password as compromised |
| Anything live depending on it | **CONFIRMED** none: the legacy project's tables are empty and the app has never served production traffic from it |
| Rotation via API | **CONFIRMED impossible** — the Supabase connector exposes project, branch, key and secret management but no database-password reset; the pooler URL must be regenerated in the dashboard |
| Exposure on GitHub | **CONFIRMED** the string is not present in the current branch (see `docs/SOURCE-DB-FORENSICS.md`); it must also be scrubbed from the old deployment logs, which are provider-side |

Recommended resolution at cutover (requires your approval, then two minutes of dashboard work):
create the production project fresh (or reset the password on the existing one), and set
`DATABASE_URL` **only** as a Vercel environment variable — never in the repo, never in a log.
The app already refuses to boot without `DATABASE_URL` (`src/db/index.ts`), so a missing value
fails loudly rather than falling back to a default.

## 2. Authentication

| Control | Evidence |
| --- | --- |
| Password storage | scrypt with a 16-byte random salt per password, `timingSafeEqual` comparison, asynchronous (does not block the event loop). **CONFIRMED** `src/lib/crypto.ts` |
| Password policy | `validatePassword()` — minimum length and no trivially weak values. **CONFIRMED** |
| Login enumeration | Unknown emails are still verified against `DUMMY_PASSWORD_HASH` so timing does not reveal account existence. **CONFIRMED** |
| Login throttling | 30 attempts / 15 min per IP **and** 10 / 15 min per IP+email. **CONFIRMED** |
| Registration throttling | 10 accounts / hour / IP. **CONFIRMED** |
| Password reset | 32-byte token, stored only as a SHA-256 digest, 1-hour expiry, single use (deleted on consume), 10 requests / hour / IP. **CONFIRMED** |
| Password change | Requires the current password, 10 / 15 min per account. **CONFIRMED** |
| Owner bootstrap | `/api/auth?action=setup` works **only** when no owner/admin exists, requires `ADMIN_SETUP_TOKEN` (≥32 chars) compared in constant time, and only accepts the owner email configured in `src/config/site.ts`. 5 attempts / hour. **CONFIRMED** |

## 3. Sessions

* 256-bit random token; only its SHA-256 digest is stored (`sessions.token`). Legacy plaintext
  tokens are accepted once and upgraded in place. **CONFIRMED**
* Cookie: `httpOnly`, `SameSite=Lax`, `Secure` whenever the request arrived over HTTPS,
  `Path=/`, 30-day lifetime. **CONFIRMED**
* Expiry is enforced in SQL (`expires_at > now()`) on every request — both in the middleware and
  in `getCurrentProfile()`. **CONFIRMED**
* Logout deletes the row (not just the cookie), accepting either the hashed or legacy form.
* CSRF: every mutating request carrying an `Origin` must match the request host, else 403. Live
  check: `POST /api/auth?action=logout` with `Origin: https://evil.example` → **403**. Combined
  with `SameSite=Lax`, cross-site mutations are blocked twice.

## 4. Authorization matrix (who can reach what)

| Surface | Anonymous | Student | Moderator | Admin | Owner |
| --- | --- | --- | --- | --- | --- |
| Homepage, `/courses`, `/programmes`, course pages | ✅ read | ✅ | ✅ | ✅ | ✅ |
| `/materials`, `/materials/[id]` | ✅ (subject to each material's access level) | ✅ | ✅ | ✅ | ✅ |
| `/weeks`, `/slides/[id]`, `/calendar` | ✅ public content | ✅ | ✅ | ✅ | ✅ |
| `/dashboard`, `/quizzes`, `/assistant`, `/forum`, `/assignments`, `/profile` | ❌ redirect to sign-in | ✅ | ✅ | ✅ | ✅ |
| `/api/me`, `/api/attempts`, `/api/forum`, `/api/assistant`, `/api/profile` | ❌ 401 | ✅ | ✅ | ✅ | ✅ |
| `/api/files/[id]` | ❌ 401/404 unless the material is `public`+published | ✅ per material access | ✅ | ✅ all | ✅ all |
| `/admin/**` pages | ❌ 307 → `/login?next=…` | ❌ → `/dashboard` | ❌ | ✅ | ✅ |
| `/api/admin/**` mutations | ❌ 401 | ❌ 401 | ❌ 401 | ✅ | ✅ |
| Role changes | ❌ | ❌ | ❌ | ❌ | ✅ only |

Live checks on a production build (dummy `DATABASE_URL`, no data): `/api/admin/content`,
`/api/admin/settings`, `/api/admin/students`, `/api/me`, `/api/attempts` all returned **401**
unauthenticated; `/admin/courses` returned **307** to `/login`; `/dashboard` served only the
public shell plus a redirect instruction — no student data in the body. **CONFIRMED**

## 5. Owner protection (finding fixed today)

**Finding.** `DELETE /api/admin/students` refused to delete *another administrator* but its check
was `target.role === "admin"` only, so an **admin could delete the owner's profile**. In the same
route, `POST` minted a password-reset link for *any* profile id, so an admin could also reset the
owner's password. Either path is a privilege escalation from admin to owner (or a permanent
lockout). **CONFIRMED** by reading the route.

**Fix.** New pure module `src/lib/account-guard.ts` with one function,
`accountActionError(action, actor, target)`, now called by the route:

* `delete` — the owner row can never be deleted (by anyone, including the owner); only the owner
  may delete another administrator; nobody may delete their own account.
* `reset` — only the owner may mint a reset link for the owner or for any staff account.
* `role` — owner-only, and the owner's own role cannot be reassigned here (unchanged behaviour,
  now expressed in one place).

Four regression tests cover the escalation paths (`tests/security.test.mjs`). 36/36 tests pass.
The owner is therefore not removable, resettable or demotable by an administrator; ownership can
only be changed by a deliberate SQL update, which is the intended "cannot be transferred
accidentally" property. **CONFIRMED**

## 6. File and material access

* One central decision function, `resolveAccess()` (`src/lib/access-core.ts`): separate
  `visible` and `accessible` flags, four levels (`public`, `member`, `enrolled`, `licensed`),
  staff bypass, unpublished content invisible to non-staff, and **unknown values fail closed**.
* `/api/files/[id]` resolves the owning material and calls that gate **before any bytes are
  read**; orphaned files (no material row) are staff-only. **CONFIRMED**
* Responses force `attachment` for `text/html`, `svg`, `xml`, `javascript` (stored-XSS
  defence), send `X-Content-Type-Options: nosniff`, and `Cache-Control: private`.
* `/materials/[id]` shows a lock panel instead of the body when the viewer is not entitled, so
  restricted material leaks neither content nor a download link.
* Quiz answer keys are not served before submission: attempts are graded server-side from the
  stored key, and the questions endpoint strips `correct`. **INFERRED** (code path inspected, not
  exercised against a live database in this sandbox).

## 7. API and transport hardening

* All nine `/api/admin/**` route files guard every exported handler (`requireApiAdmin()` or the
  older `isAdmin()`); verified handler by handler, not just file by file.
* `poweredByHeader: false` (no `X-Powered-By`).
* **Added today** (`next.config.ts`): `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-DNS-Prefetch-Control: off`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`,
  `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Verified on a running
  production server (`curl -I /login`). **CONFIRMED**
* **Added today**: the AI assistant is now rate-limited to 30 questions/hour/account — before
  this, any signed-in user could drive unlimited paid provider calls.
* Rate limiting is database-backed (survives serverless cold starts) and **fails open** by
  design if the limiter table is unavailable — the trade-off is documented in `src/lib/rate-limit.ts`.

## 8. Remaining gaps (honest list)

| Gap | Impact | Suggested handling |
| --- | --- | --- |
| Supabase password still compromised | Anyone with the old string can reach that project | Rotate/regenerate at cutover, before any production traffic (§1) |
| No Content-Security-Policy | Weakens defence in depth against XSS | Needs nonce-based CSP with careful testing; deliberately not bolted on today |
| No MFA | Owner account protected by password only | Optional follow-up; TOTP for `owner`/`admin` |
| No email verification | Anyone can register with any address | Acceptable for a study platform; note it |
| Sessions last 30 days, no "sign out everywhere" | A stolen cookie works until expiry | Add a session list/revoke page later |
| Owner hand-over has no UI | Ownership changes need SQL | Intentional: prevents accidental transfer |
| Public leaderboard shows display names + scores | Minor privacy exposure (no emails) | Keep as-is or gate behind sign-in |
| Owner's email/phone appear in the public footer | Deliberate contact info, but scrapable | Change `src/config/site.ts` if undesired |
| Assistant needs `OPENAI_API_KEY` | Feature returns a clear "not switched on" 503 | Set the key when the assistant is wanted |
| `ADMIN_SETUP_TOKEN` needed only once | If unset, setup returns 503 (safe) | Set it, bootstrap the owner, then remove it |
| ~~Old `scripts/seed.mjs` present~~ | Was a truncating script | **Fixed** — removed (A5); `npm run seed` now points at the create-only seeder |

## 9. Verification performed

`npx tsc --noEmit` clean · `npm run build` clean · `npm test` 36/36 · production server probes
listed in §4 and §7 · `curl -I` header evidence · role/owner rules exercised by unit tests.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ROLES, isModeratorRole, isStaffRole, roleLabel } from "../src/lib/roles.ts";
import { accountActionError, isStaff } from "../src/lib/account-guard.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");

// Every decision the app makes about a role, in one table. If a future change
// starts treating the owner as a lesser account again, these fail immediately.
const EXPECTED = {
  student:   { staff: false, moderator: false, label: "Student",       adminArea: false, reviewSubmissions: false, viewResults: false, hiddenForum: false, changeRoles: false },
  moderator: { staff: false, moderator: true,  label: "Moderator",     adminArea: false, reviewSubmissions: false, viewResults: false, hiddenForum: true,  changeRoles: false },
  admin:     { staff: true,  moderator: true,  label: "Administrator", adminArea: true,  reviewSubmissions: true,  viewResults: true,  hiddenForum: true,  changeRoles: false },
  owner:     { staff: true,  moderator: true,  label: "Owner",         adminArea: true,  reviewSubmissions: true,  viewResults: true,  hiddenForum: true,  changeRoles: true  },
};

// --- predicates -------------------------------------------------------------

test("isStaffRole marks exactly admin and owner as staff", () => {
  for (const role of ROLES) {
    assert.equal(isStaffRole(role), EXPECTED[role].staff, `isStaffRole(${role})`);
  }
  for (const empty of [null, undefined, "", "Student", "OWNER", "superuser"]) {
    assert.equal(isStaffRole(empty), false, `isStaffRole(${JSON.stringify(empty)})`);
  }
});

test("isModeratorRole includes moderators, admins and owners", () => {
  for (const role of ROLES) {
    assert.equal(isModeratorRole(role), EXPECTED[role].moderator, `isModeratorRole(${role})`);
  }
  assert.equal(isModeratorRole(null), false);
  assert.equal(isModeratorRole("student"), false);
});

test("the owner is never treated as a lesser admin", () => {
  for (const role of ROLES) {
    if (!EXPECTED[role].staff) continue;
    assert.equal(isModeratorRole(role), true, `${role} must keep moderator rights`);
  }
  // An owner gets everything an admin gets.
  assert.deepEqual(
    ROLES.filter((r) => EXPECTED[r].adminArea).sort(),
    ["admin", "owner"],
  );
});

// --- labels -----------------------------------------------------------------

test("roleLabel names all four roles distinctly", () => {
  for (const role of ROLES) {
    assert.equal(roleLabel(role), EXPECTED[role].label, `roleLabel(${role})`);
  }
  const labels = ROLES.map(roleLabel);
  assert.equal(new Set(labels).size, 4, "labels must be unique");
});

test("roleLabel never mislabels a non-student as Student", () => {
  for (const role of ["owner", "admin", "moderator"]) {
    assert.notEqual(roleLabel(role), "Student", `${role} must not read as Student`);
  }
});

test("roleLabel degrades safely for unknown or missing values", () => {
  assert.equal(roleLabel(null), "Member");
  assert.equal(roleLabel(undefined), "Member");
  assert.equal(roleLabel(""), "Member");
  assert.equal(roleLabel("   "), "Member");
  assert.equal(roleLabel("owner"), "Owner", "must be case-sensitive, not fuzzy");
  assert.equal(roleLabel("teaching_assistant"), "Teaching_assistant");
});

// --- owner-only account administration --------------------------------------

const actor = (role) => ({ id: 1, role });
const target = (role, id = 2) => ({ id, role });

test("only the owner may change another account's role", () => {
  for (const role of ROLES) {
    const refusal = accountActionError("role", actor(role), target("student"));
    if (role === "owner") {
      assert.equal(refusal, null, "owner may change roles");
    } else {
      assert.match(String(refusal), /Only the owner/i, `${role} must not change roles`);
    }
  }
});

test("the owner role itself can never be reassigned or removed", () => {
  // Nobody — not even another owner-shaped actor — can re-role the owner row.
  assert.match(String(accountActionError("role", actor("owner"), target("owner"))), /cannot be changed/i);
  // An owner row can never be deleted, by an admin or by another account.
  assert.match(String(accountActionError("delete", actor("admin"), target("owner"))), /cannot be deleted/i);
  assert.match(String(accountActionError("delete", actor("owner"), target("owner", 9))), /cannot be deleted/i);
  // Owners cannot delete themselves either.
  assert.match(String(accountActionError("delete", actor("owner"), target("owner", 1))), /your own/i);
  // Only an owner may mint an owner reset link.
  assert.match(String(accountActionError("reset", actor("admin"), target("owner"))), /Only the owner/i);
});

test("moderators have no account-administration powers over staff", () => {
  assert.match(String(accountActionError("role", actor("moderator"), target("student"))), /Only the owner/i);
  assert.match(
    String(accountActionError("reset", actor("moderator"), target("admin"))),
    /Only the owner can issue a reset link/i,
  );
  assert.match(
    String(accountActionError("delete", actor("moderator"), target("admin"))),
    /Only the owner can remove an administrator/i,
  );
  // Moderators never reach the account routes at all: those require staff.
  assert.equal(isStaffRole("moderator"), false);
});

test("account-guard's local isStaff agrees with the shared helper", () => {
  // account-guard stays dependency-free so tests can import it directly; this
  // guard fails if the two definitions ever drift apart.
  for (const role of [...ROLES, null, undefined, "", "admin ", "Owner"]) {
    assert.equal(isStaff(role), isStaffRole(role), `isStaff(${String(role)}) must equal isStaffRole`);
  }
});

// --- regression guards on the wiring ---------------------------------------

test("the profile badge renders the real role label, not a hard-coded Student", () => {
  const page = read("src/app/profile/page.tsx");
  assert.match(page, /roleLabel\(profile\.role\)/, "profile must use roleLabel");
  assert.doesNotMatch(page, /:\s*"Student"/, "profile must not hard-code the student label");
});

test("Admin -> Students counts staff and moderators by capability", () => {
  const page = read("src/app/admin/students/page.tsx");
  assert.match(page, /isStaffRole\(s\.role\)/, "staff count must include the owner");
  assert.match(page, /roleLabel\(student\.role\)/, "row badge must use roleLabel");
  assert.doesNotMatch(page, /filter\(\(s\) => s\.role === "admin"\)/, "old admin-only count must be gone");
});

test("login and setup send staff to the admin area", () => {
  for (const path of ["src/app/login/page.tsx", "src/app/setup/page.tsx"]) {
    const page = read(path);
    assert.match(page, /isStaffRole\(profile\.role\) \? "\/admin"/, `${path} must use isStaffRole`);
    assert.doesNotMatch(page, /profile\.role === "admin"/, `${path} must not special-case admin only`);
  }
});

test("submission review and quiz results treat the owner as staff", () => {
  const submissions = read("src/app/api/submissions/[id]/route.ts");
  assert.match(submissions, /isStaffRole\(profile\.role\)/, "owner must be able to review submissions");
  assert.doesNotMatch(submissions, /profile\.role === "admin"/);

  const results = read("src/app/quizzes/[id]/result/[attemptId]/page.tsx");
  assert.match(results, /!isStaffRole\(profile\.role\)/, "owner must be able to open exam results");
  assert.doesNotMatch(results, /profile\.role !== "admin"/);
});

test("hidden forum posts are visible to moderators and staff, not students", () => {
  const page = read("src/app/forum/[id]/page.tsx");
  assert.match(page, /isModeratorRole\(profile\?\.role\)/, "forum must use isModeratorRole");
  assert.doesNotMatch(page, /profile\?\.role === "admin"/);
  assert.equal(isModeratorRole("student"), false, "students still cannot see hidden posts");
});

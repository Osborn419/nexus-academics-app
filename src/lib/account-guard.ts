/**
 * Owner-protection rules for account administration.
 *
 * The platform has four roles: student < moderator < admin < owner. The owner
 * is the single account that can appoint/demote staff, so it must never be
 * removable, resettable or demotable by anyone else — otherwise an admin could
 * take the platform over (or lock the owner out) by accident or design.
 *
 * These rules are pure functions so they can be unit-tested without a database,
 * and both `/api/admin/students` and `/api/admin/academics` call them before
 * touching a profile row.
 */

export type Role = "student" | "moderator" | "admin" | "owner";

export function isStaff(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

export type AccountAction = "reset" | "delete" | "role";

export interface AccountActor {
  id: number;
  role: string | null | undefined;
}

export interface AccountTarget {
  id: number;
  role: string | null | undefined;
}

/**
 * Returns a human-readable refusal, or `null` when the action is allowed.
 * Callers surface the string as a 400/403 response; keeping the wording here
 * means the UI and the tests describe the same rule.
 */
export function accountActionError(
  action: AccountAction,
  actor: AccountActor,
  target: AccountTarget,
): string | null {
  const actorIsOwner = actor.role === "owner";

  if (action === "role") {
    if (!actorIsOwner) return "Only the owner can change roles.";
    if (target.role === "owner") return "The owner role cannot be changed here.";
    return null;
  }

  if (action === "reset") {
    // Only the owner may mint a reset link for the owner account.
    if (target.role === "owner" && !actorIsOwner) {
      return "Only the owner can reset the owner account.";
    }
    if (isStaff(target.role) && !actorIsOwner) {
      return "Only the owner can issue a reset link for a staff account.";
    }
    return null;
  }

  // delete
  if (actor.id === target.id) return "You cannot delete your own administrator account.";
  if (target.role === "owner") {
    return "The owner account cannot be deleted. Transfer ownership first.";
  }
  if (isStaff(target.role) && !actorIsOwner) {
    return "Only the owner can remove an administrator.";
  }
  return null;
}

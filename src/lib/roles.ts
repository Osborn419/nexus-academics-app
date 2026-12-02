/**
 * Role vocabulary and display labels.
 *
 * Deliberately free of database, crypto and framework imports so the same
 * definitions can be used from server components, client components and the
 * unit tests. `src/lib/auth.ts` re-exports the predicates for existing call
 * sites, so there is one implementation of the hierarchy:
 *
 *     student < moderator < admin < owner
 *
 * - **staff** (admin + owner) get the whole admin area and admin APIs;
 * - **moderators** moderate forum content but do not get the admin area;
 * - the **owner** is the single account that appoints staff and always keeps
 *   full staff rights — it is never a "lesser admin".
 */

export const ROLES = ["student", "moderator", "admin", "owner"] as const;

export type Role = (typeof ROLES)[number];

/** Staff roles get full administrative access to the dashboard and admin APIs. */
export function isStaffRole(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/** Moderators (and staff) may moderate forum content. */
export function isModeratorRole(role: string | null | undefined): boolean {
  return role === "moderator" || isStaffRole(role);
}

/**
 * Human label for a role. Used for badges so every surface names the four
 * roles the same way instead of defaulting anything non-admin to "Student".
 */
export function roleLabel(role: string | null | undefined): string {
  switch (role) {
    case "owner":
      return "Owner";
    case "admin":
      return "Administrator";
    case "moderator":
      return "Moderator";
    case "student":
      return "Student";
    default:
      // Unknown/legacy value: show it capitalised rather than mislabelling an
      // account as a student, and fall back to a neutral word when absent.
      if (typeof role === "string" && role.trim()) {
        const trimmed = role.trim();
        return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
      }
      return "Member";
  }
}

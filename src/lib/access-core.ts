/**
 * Central access decision for learning resources — the single source of truth
 * for the hybrid PUBLIC / MEMBER / ENROLLED / LICENSED model
 * (docs/MIGRATION-DESIGN.md §2.4).
 *
 * Pure module: no database, no Next.js imports — unit-testable anywhere.
 * Callers gather the viewer facts (signed in? enrolled? licence held?) and this
 * module answers two separate questions:
 *
 *   - `visible`     — may the resource appear in listings/catalogues?
 *   - `accessible`  — may the viewer open/download it?
 *
 * Visibility and accessibility are deliberately separate: locked resources stay
 * visible (with a lock state) so students can see what enrolment unlocks, while
 * unpublished resources are invisible to everyone except staff.
 */

export type AccessLevel = "public" | "member" | "enrolled" | "licensed";

export interface ViewerContext {
  /** Signed-in user (any role)? */
  isMember: boolean;
  /** Staff (owner/admin) bypass every gate. */
  isStaff: boolean;
  /**
   * Enrolled in the resource's offering — or, for course-level resources
   * (offeringId NULL), enrolled in ANY offering of the course or in the
   * course itself via a legacy course-level enrolment.
   */
  isEnrolled: boolean;
  /** Holds at least one of the licences attached to the resource. */
  hasLicense: boolean;
}

export interface ResourceAccess {
  access: AccessLevel;
  published: boolean;
}

export type AccessDecision =
  | { visible: false; accessible: false; reason: "unpublished" }
  | { visible: true; accessible: true; reason: "granted" }
  | { visible: true; accessible: false; reason: "requires-sign-in" | "requires-enrolment" | "requires-license" };

export function resolveAccess(resource: ResourceAccess, viewer: ViewerContext): AccessDecision {
  if (!resource.published && !viewer.isStaff) {
    return { visible: false, accessible: false, reason: "unpublished" };
  }
  if (viewer.isStaff) {
    return { visible: true, accessible: true, reason: "granted" };
  }

  switch (resource.access) {
    case "public":
      return { visible: true, accessible: true, reason: "granted" };
    case "member":
      return viewer.isMember
        ? { visible: true, accessible: true, reason: "granted" }
        : { visible: true, accessible: false, reason: "requires-sign-in" };
    case "enrolled":
      return viewer.isEnrolled
        ? { visible: true, accessible: true, reason: "granted" }
        : { visible: true, accessible: false, reason: "requires-enrolment" };
    case "licensed":
      return viewer.hasLicense
        ? { visible: true, accessible: true, reason: "granted" }
        : { visible: true, accessible: false, reason: "requires-license" };
    default: {
      // Unknown value (future level or data corruption): fail CLOSED.
      return { visible: true, accessible: false, reason: "requires-license" };
    }
  }
}

/** HTTP status for a denied decision (sign-in missing → 401, otherwise 403/404). */
export function deniedStatus(decision: AccessDecision): number {
  if (decision.reason === "unpublished") return 404;
  if (decision.reason === "requires-sign-in") return 401;
  return 403;
}

/** The denial reasons that still allow the resource to be LISTED (locked). */
export type LockReason = "requires-sign-in" | "requires-enrolment" | "requires-license";

/** Lock badge reason for listings, or undefined when fully accessible. */
export function lockReasonOf(decision: AccessDecision | undefined): LockReason | undefined {
  if (!decision || decision.accessible || !decision.visible) return undefined;
  // Type-level guarantee: a visible-but-denied decision always carries a lock reason.
  return decision.reason;
}

/** Short human label describing what unlocks a denied resource. */
export function accessRequirementLabel(reason: AccessDecision["reason"]): string {
  switch (reason) {
    case "requires-sign-in":
      return "Sign in to access this resource";
    case "requires-enrolment":
      return "Enrol in this course to access this resource";
    case "requires-license":
      return "Requires specific access granted by an administrator";
    case "unpublished":
      return "This resource is not published";
    default:
      return "Access restricted";
  }
}

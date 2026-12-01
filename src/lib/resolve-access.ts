import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import {
  courseOfferings,
  enrolments,
  materialLicenses,
  offeringEnrolments,
  profileLicenses,
} from "@/db/schema";
import { isStaffRole, type Profile } from "@/lib/auth";
import {
  resolveAccess,
  type AccessDecision,
  type AccessLevel,
} from "@/lib/access-core";

export { deniedStatus, type AccessDecision } from "@/lib/access-core";

/** The subset of a material row the access decision needs. */
export interface AccessControlled {
  id: number;
  courseId: number;
  offeringId: number | null;
  access: string;
  published: boolean;
}

/**
 * Everything we know about the viewer that access decisions depend on,
 * fetched ONCE per request regardless of how many materials are listed.
 */
export interface ViewerAccessSnapshot {
  isMember: boolean;
  isStaff: boolean;
  /** Legacy course-level enrolments (enrolments table). */
  enrolledCourseIds: Set<number>;
  /** Offering-level enrolments. */
  enrolledOfferingIds: Set<number>;
  /** Courses covered by those offering enrolments. */
  enrolledOfferingCourseIds: Set<number>;
  /** Licences the viewer currently holds (unexpired). */
  licenseIds: Set<number>;
}

const EMPTY_SNAPSHOT: ViewerAccessSnapshot = {
  isMember: false,
  isStaff: false,
  enrolledCourseIds: new Set(),
  enrolledOfferingIds: new Set(),
  enrolledOfferingCourseIds: new Set(),
  licenseIds: new Set(),
};

export async function getViewerAccessSnapshot(
  profile: Profile | null,
): Promise<ViewerAccessSnapshot> {
  if (!profile) return EMPTY_SNAPSHOT;
  if (isStaffRole(profile.role)) {
    return { ...EMPTY_SNAPSHOT, isMember: true, isStaff: true };
  }

  const [courseRows, offeringRows, licenseRows] = await Promise.all([
    db
      .select({ courseId: enrolments.courseId })
      .from(enrolments)
      .where(eq(enrolments.profileId, profile.id)),
    db
      .select({
        offeringId: offeringEnrolments.offeringId,
        courseId: courseOfferings.courseId,
      })
      .from(offeringEnrolments)
      .innerJoin(courseOfferings, eq(offeringEnrolments.offeringId, courseOfferings.id))
      .where(eq(offeringEnrolments.profileId, profile.id)),
    db
      .select({ licenseId: profileLicenses.licenseId })
      .from(profileLicenses)
      .where(
        and(
          eq(profileLicenses.profileId, profile.id),
          or(isNull(profileLicenses.expiresAt), gt(profileLicenses.expiresAt, new Date())),
        ),
      ),
  ]);

  return {
    isMember: true,
    isStaff: false,
    enrolledCourseIds: new Set(courseRows.map((row) => row.courseId)),
    enrolledOfferingIds: new Set(offeringRows.map((row) => row.offeringId)),
    enrolledOfferingCourseIds: new Set(offeringRows.map((row) => row.courseId)),
    licenseIds: new Set(licenseRows.map((row) => row.licenseId)),
  };
}

/** licence ids required per material, for materials whose access = 'licensed'. */
async function getRequiredLicenses(materialIds: number[]): Promise<Map<number, Set<number>>> {
  const map = new Map<number, Set<number>>();
  if (materialIds.length === 0) return map;
  const rows = await db
    .select({ materialId: materialLicenses.materialId, licenseId: materialLicenses.licenseId })
    .from(materialLicenses)
    .where(inArray(materialLicenses.materialId, materialIds));
  for (const row of rows) {
    const set = map.get(row.materialId) ?? new Set<number>();
    set.add(row.licenseId);
    map.set(row.materialId, set);
  }
  return map;
}

function isEnrolledFor(material: AccessControlled, snapshot: ViewerAccessSnapshot): boolean {
  if (material.offeringId !== null) {
    // Offering-specific resource: only that offering's enrolment counts.
    return snapshot.enrolledOfferingIds.has(material.offeringId);
  }
  // Course-level resource: any offering of the course, or a legacy
  // course-level enrolment.
  return (
    snapshot.enrolledOfferingCourseIds.has(material.courseId) ||
    snapshot.enrolledCourseIds.has(material.courseId)
  );
}

function hasLicenseFor(
  material: AccessControlled,
  snapshot: ViewerAccessSnapshot,
  required: Map<number, Set<number>>,
): boolean {
  if (material.access !== "licensed") return false;
  const needed = required.get(material.id);
  // A 'licensed' material with no licence attached is accessible to no one
  // except staff (fail closed) — admins must attach a licence to open it up.
  if (!needed || needed.size === 0) return false;
  for (const id of needed) if (snapshot.licenseIds.has(id)) return true;
  return false;
}

function decide(
  material: AccessControlled,
  snapshot: ViewerAccessSnapshot,
  required: Map<number, Set<number>>,
): AccessDecision {
  return resolveAccess(
    { access: material.access as AccessLevel, published: material.published },
    {
      isMember: snapshot.isMember,
      isStaff: snapshot.isStaff,
      isEnrolled: isEnrolledFor(material, snapshot),
      hasLicense: hasLicenseFor(material, snapshot, required),
    },
  );
}

/** Access decision for ONE material. */
export async function resolveMaterialAccess(
  material: AccessControlled,
  profile: Profile | null,
): Promise<AccessDecision> {
  const snapshot = await getViewerAccessSnapshot(profile);
  const required =
    material.access === "licensed" ? await getRequiredLicenses([material.id]) : new Map();
  return decide(material, snapshot, required);
}

/**
 * Batch decisions for listings — a fixed number of queries no matter how
 * many materials are shown.
 */
export async function resolveMaterialsAccess(
  list: AccessControlled[],
  profile: Profile | null,
): Promise<Map<number, AccessDecision>> {
  const snapshot = await getViewerAccessSnapshot(profile);
  const licensedIds = list.filter((m) => m.access === "licensed").map((m) => m.id);
  const required = await getRequiredLicenses(licensedIds);
  return new Map(list.map((material) => [material.id, decide(material, snapshot, required)]));
}

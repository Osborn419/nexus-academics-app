import { NextResponse } from "next/server";
import { and, count, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  academicTerms,
  academicUnits,
  auditLog,
  courseOfferings,
  courses,
  curricula,
  curriculumRequirements,
  licenses,
  materialLicenses,
  materials,
  offeringEnrolments,
  profileLicenses,
  profiles,
  programmeLevels,
  programmes,
} from "@/db/schema";
import { requireApiAdmin } from "@/lib/admin-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Administration API for the university-wide academic structure:
 * units, programmes, levels, curricula, requirements, terms, offerings,
 * offering enrolments, licences and roles. Every mutation is audit-logged.
 */

const UNIT_KINDS = ["college", "school", "faculty", "institute", "department", "unit"] as const;
const DEGREE_TYPES = ["undergraduate", "postgraduate", "diploma", "certificate"] as const;
const REQUIREMENTS = ["compulsory", "elective", "optional"] as const;
const OFFERING_STATUSES = ["draft", "open", "closed", "archived"] as const;

function text(value: unknown, max = 200): string {
  return String(value ?? "").trim().slice(0, max);
}

function id(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function slugifyName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

async function audit(actorId: number, action: string, entity: string, entityId: number | string, details: Record<string, unknown> = {}) {
  try {
    await db.insert(auditLog).values({ actorId, action, entity, entityId: String(entityId), details });
  } catch {
    // Auditing must never break the mutation itself.
  }
}

export async function POST(request: Request) {
  const kind = new URL(request.url).searchParams.get("kind") || "";
  const { profile, response } = await requireApiAdmin();
  if (response) return response;
  const actor = profile!;

  let payload: Record<string, unknown> = {};
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  /* ------------------------------------------------- structure: units */
  if (kind === "unit") {
    const name = text(payload.name);
    const unitKind = text(payload.kind, 20);
    const parentId = payload.parentId == null ? null : id(payload.parentId);
    if (name.length < 3) return NextResponse.json({ error: "Please enter the unit's full name." }, { status: 400 });
    if (!UNIT_KINDS.includes(unitKind as (typeof UNIT_KINDS)[number])) {
      return NextResponse.json({ error: "Choose a unit type." }, { status: 400 });
    }
    if (payload.parentId != null && parentId === null) {
      return NextResponse.json({ error: "Invalid parent unit." }, { status: 400 });
    }
    const slug = slugifyName(name);
    if (!slug) return NextResponse.json({ error: "That name cannot form a valid identifier." }, { status: 400 });
    try {
      const [created] = await db
        .insert(academicUnits)
        .values({ name, kind: unitKind, parentId, slug, description: text(payload.description, 2000) })
        .returning({ id: academicUnits.id });
      await audit(actor.id, "unit.create", "academic_units", created.id, { name, kind: unitKind });
      return NextResponse.json({ ok: true, id: created.id });
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        return NextResponse.json({ error: "A unit with that name already exists." }, { status: 409 });
      }
      throw error;
    }
  }

  /* ------------------------------------------------------- programmes */
  if (kind === "programme") {
    const programmeId = id(payload.id);
    if (programmeId) {
      // Update (rename / publish / verify / describe).
      const updates: Partial<typeof programmes.$inferInsert> = {};
      if (payload.name !== undefined) {
        const name = text(payload.name);
        if (name.length < 3) return NextResponse.json({ error: "Programme name is too short." }, { status: 400 });
        updates.name = name;
      }
      if (payload.published !== undefined) updates.published = payload.published === true;
      if (payload.verified !== undefined) updates.verified = payload.verified === true;
      if (payload.description !== undefined) updates.description = text(payload.description, 2000);
      if (payload.durationYears !== undefined) {
        const years = id(payload.durationYears);
        updates.durationYears = years;
      }
      await db.update(programmes).set(updates).where(eq(programmes.id, programmeId));
      await audit(actor.id, "programme.update", "programmes", programmeId, updates as Record<string, unknown>);
      return NextResponse.json({ ok: true, id: programmeId });
    }
    const departmentId = id(payload.departmentId);
    const name = text(payload.name);
    if (!departmentId) return NextResponse.json({ error: "Choose the department." }, { status: 400 });
    if (name.length < 3) return NextResponse.json({ error: "Please enter the programme name." }, { status: 400 });
    const degreeType = text(payload.degreeType, 20) || "undergraduate";
    if (!DEGREE_TYPES.includes(degreeType as (typeof DEGREE_TYPES)[number])) {
      return NextResponse.json({ error: "Invalid degree type." }, { status: 400 });
    }
    const slug = slugifyName(name);
    try {
      const [created] = await db
        .insert(programmes)
        .values({
          departmentId,
          name,
          slug,
          degreeType,
          durationYears: id(payload.durationYears),
          description: text(payload.description, 2000),
        })
        .returning({ id: programmes.id });
      await audit(actor.id, "programme.create", "programmes", created.id, { name });
      return NextResponse.json({ ok: true, id: created.id });
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        return NextResponse.json({ error: "A programme with that name already exists." }, { status: 409 });
      }
      throw error;
    }
  }

  if (kind === "level") {
    const programmeId = id(payload.programmeId);
    const rank = id(payload.rank);
    const label = text(payload.label, 60);
    if (!programmeId || !rank || rank > 10) return NextResponse.json({ error: "Programme and rank (1-10) are required." }, { status: 400 });
    if (label.length < 2) return NextResponse.json({ error: "Please give the level a label." }, { status: 400 });
    await db
      .insert(programmeLevels)
      .values({ programmeId, rank, label })
      .onConflictDoUpdate({
        target: [programmeLevels.programmeId, programmeLevels.rank],
        set: { label },
      });
    await audit(actor.id, "level.upsert", "programme_levels", `${programmeId}:${rank}`, { label });
    return NextResponse.json({ ok: true });
  }

  /* -------------------------------------------------------- curricula */
  if (kind === "curriculum") {
    const curriculumId = id(payload.id);
    if (curriculumId && payload.status !== undefined) {
      const status = text(payload.status, 20);
      if (!["draft", "active", "superseded"].includes(status)) {
        return NextResponse.json({ error: "Invalid curriculum status." }, { status: 400 });
      }
      const [current] = await db.select().from(curricula).where(eq(curricula.id, curriculumId)).limit(1);
      if (!current) return NextResponse.json({ error: "Curriculum not found." }, { status: 404 });
      if (status === "active") {
        // Only one active curriculum per programme: supersede the others.
        await db
          .update(curricula)
          .set({ status: "superseded" })
          .where(and(eq(curricula.programmeId, current.programmeId), eq(curricula.status, "active")));
      }
      await db.update(curricula).set({ status }).where(eq(curricula.id, curriculumId));
      await audit(actor.id, "curriculum.status", "curricula", curriculumId, { status });
      return NextResponse.json({ ok: true });
    }
    const programmeId = id(payload.programmeId);
    const versionLabel = text(payload.versionLabel, 60);
    const effectiveFromYear = text(payload.effectiveFromYear, 20);
    if (!programmeId || versionLabel.length < 2) {
      return NextResponse.json({ error: "Programme and version label are required." }, { status: 400 });
    }
    if (!/^\d{4}\/\d{4}$/.test(effectiveFromYear)) {
      return NextResponse.json({ error: "Effective year must look like 2026/2027." }, { status: 400 });
    }
    try {
      const [created] = await db
        .insert(curricula)
        .values({ programmeId, versionLabel, effectiveFromYear })
        .returning({ id: curricula.id });
      await audit(actor.id, "curriculum.create", "curricula", created.id, { versionLabel });
      return NextResponse.json({ ok: true, id: created.id });
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        return NextResponse.json({ error: "That version already exists for this programme." }, { status: 409 });
      }
      throw error;
    }
  }

  if (kind === "requirement") {
    const curriculumId = id(payload.curriculumId);
    const courseId = id(payload.courseId);
    const requirement = text(payload.requirement, 20) || "compulsory";
    const levelRank = id(payload.levelRank) ?? 1;
    if (!curriculumId || !courseId) return NextResponse.json({ error: "Curriculum and course are required." }, { status: 400 });
    if (!REQUIREMENTS.includes(requirement as (typeof REQUIREMENTS)[number])) {
      return NextResponse.json({ error: "Invalid requirement type." }, { status: 400 });
    }
    const semester = payload.semester == null ? null : id(payload.semester);
    const electiveGroup = text(payload.electiveGroup, 120) || null;
    const minGroupCredits = payload.minGroupCredits == null ? null : id(payload.minGroupCredits);
    await db
      .insert(curriculumRequirements)
      .values({ curriculumId, courseId, requirement, levelRank, semester, electiveGroup, minGroupCredits })
      .onConflictDoUpdate({
        target: [curriculumRequirements.curriculumId, curriculumRequirements.courseId],
        set: { requirement, levelRank, semester, electiveGroup, minGroupCredits },
      });
    await audit(actor.id, "requirement.upsert", "curriculum_requirements", `${curriculumId}:${courseId}`, { requirement, levelRank });
    return NextResponse.json({ ok: true });
  }

  /* ------------------------------------------------------------ terms */
  if (kind === "term") {
    const termId = id(payload.id);
    if (termId && payload.isCurrent === true) {
      await db.update(academicTerms).set({ isCurrent: false }).where(eq(academicTerms.isCurrent, true));
      await db.update(academicTerms).set({ isCurrent: true }).where(eq(academicTerms.id, termId));
      await audit(actor.id, "term.set-current", "academic_terms", termId);
      return NextResponse.json({ ok: true });
    }
    const academicYear = text(payload.academicYear, 20);
    const name = text(payload.name, 60);
    if (!/^\d{4}\/\d{4}$/.test(academicYear)) {
      return NextResponse.json({ error: "Academic year must look like 2026/2027." }, { status: 400 });
    }
    if (name.length < 3) return NextResponse.json({ error: "Please name the term (e.g. First Semester)." }, { status: 400 });
    const startsOn = text(payload.startsOn, 10) || null;
    const endsOn = text(payload.endsOn, 10) || null;
    const teachingWeeks = id(payload.teachingWeeks) ?? 13;
    try {
      const [created] = await db
        .insert(academicTerms)
        .values({ academicYear, name, startsOn, endsOn, teachingWeeks })
        .returning({ id: academicTerms.id });
      await audit(actor.id, "term.create", "academic_terms", created.id, { academicYear, name });
      return NextResponse.json({ ok: true, id: created.id });
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        return NextResponse.json({ error: "That term already exists." }, { status: 409 });
      }
      throw error;
    }
  }

  /* -------------------------------------------------------- offerings */
  if (kind === "offering") {
    const offeringId = id(payload.id);
    if (offeringId) {
      const updates: Partial<typeof courseOfferings.$inferInsert> = {};
      if (payload.status !== undefined) {
        const status = text(payload.status, 20);
        if (!OFFERING_STATUSES.includes(status as (typeof OFFERING_STATUSES)[number])) {
          return NextResponse.json({ error: "Invalid offering status." }, { status: 400 });
        }
        updates.status = status;
      }
      if (payload.lecturerName !== undefined) updates.lecturerName = text(payload.lecturerName, 120);
      await db.update(courseOfferings).set(updates).where(eq(courseOfferings.id, offeringId));
      await audit(actor.id, "offering.update", "course_offerings", offeringId, updates as Record<string, unknown>);
      return NextResponse.json({ ok: true });
    }
    const courseId = id(payload.courseId);
    const termId = id(payload.termId);
    if (!courseId || !termId) return NextResponse.json({ error: "Course and term are required." }, { status: 400 });
    const sectionLabel = text(payload.sectionLabel, 10) || "A";
    const campus = text(payload.campus, 60) || "Legon";
    try {
      const [created] = await db
        .insert(courseOfferings)
        .values({ courseId, termId, sectionLabel, campus, lecturerName: text(payload.lecturerName, 120) })
        .returning({ id: courseOfferings.id });
      await audit(actor.id, "offering.create", "course_offerings", created.id, { courseId, termId, sectionLabel });
      return NextResponse.json({ ok: true, id: created.id });
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        return NextResponse.json({ error: "That section already exists for this course and term." }, { status: 409 });
      }
      throw error;
    }
  }

  if (kind === "offering-enrolment") {
    const offeringId = id(payload.offeringId);
    const email = text(payload.email, 200).toLowerCase();
    if (!offeringId || !email) return NextResponse.json({ error: "Offering and student email are required." }, { status: 400 });
    const [student] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.email, email)).limit(1);
    if (!student) return NextResponse.json({ error: "No account found for that email." }, { status: 404 });
    if (payload.remove === true) {
      await db
        .delete(offeringEnrolments)
        .where(and(eq(offeringEnrolments.offeringId, offeringId), eq(offeringEnrolments.profileId, student.id)));
      await audit(actor.id, "offering-enrolment.remove", "offering_enrolments", `${offeringId}:${student.id}`);
      return NextResponse.json({ ok: true, removed: true });
    }
    await db
      .insert(offeringEnrolments)
      .values({ offeringId, profileId: student.id })
      .onConflictDoNothing();
    await audit(actor.id, "offering-enrolment.add", "offering_enrolments", `${offeringId}:${student.id}`);
    return NextResponse.json({ ok: true });
  }

  /* --------------------------------------------------------- licences */
  if (kind === "license") {
    const name = text(payload.name, 120);
    if (name.length < 3) return NextResponse.json({ error: "Please name the licence." }, { status: 400 });
    try {
      const [created] = await db
        .insert(licenses)
        .values({ name, description: text(payload.description, 1000) })
        .returning({ id: licenses.id });
      await audit(actor.id, "license.create", "licenses", created.id, { name });
      return NextResponse.json({ ok: true, id: created.id });
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        return NextResponse.json({ error: "A licence with that name already exists." }, { status: 409 });
      }
      throw error;
    }
  }

  if (kind === "license-grant") {
    const licenseId = id(payload.licenseId);
    const email = text(payload.email, 200).toLowerCase();
    if (!licenseId || !email) return NextResponse.json({ error: "Licence and email are required." }, { status: 400 });
    const [student] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.email, email)).limit(1);
    if (!student) return NextResponse.json({ error: "No account found for that email." }, { status: 404 });
    if (payload.revoke === true) {
      await db
        .delete(profileLicenses)
        .where(and(eq(profileLicenses.profileId, student.id), eq(profileLicenses.licenseId, licenseId)));
      await audit(actor.id, "license.revoke", "profile_licenses", `${student.id}:${licenseId}`);
      return NextResponse.json({ ok: true, revoked: true });
    }
    const expiresAt = payload.expiresAt ? new Date(String(payload.expiresAt)) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      return NextResponse.json({ error: "Invalid expiry date." }, { status: 400 });
    }
    await db
      .insert(profileLicenses)
      .values({ profileId: student.id, licenseId, grantedBy: actor.id, expiresAt })
      .onConflictDoUpdate({
        target: [profileLicenses.profileId, profileLicenses.licenseId],
        set: { expiresAt, grantedBy: actor.id },
      });
    await audit(actor.id, "license.grant", "profile_licenses", `${student.id}:${licenseId}`, { expiresAt: expiresAt?.toISOString() ?? null });
    return NextResponse.json({ ok: true });
  }

  if (kind === "material-license") {
    const materialId = id(payload.materialId);
    const licenseId = id(payload.licenseId);
    if (!materialId || !licenseId) return NextResponse.json({ error: "Material and licence are required." }, { status: 400 });
    const [material] = await db.select({ id: materials.id }).from(materials).where(eq(materials.id, materialId)).limit(1);
    if (!material) return NextResponse.json({ error: "Material not found." }, { status: 404 });
    if (payload.remove === true) {
      await db
        .delete(materialLicenses)
        .where(and(eq(materialLicenses.materialId, materialId), eq(materialLicenses.licenseId, licenseId)));
      return NextResponse.json({ ok: true, removed: true });
    }
    await db.insert(materialLicenses).values({ materialId, licenseId }).onConflictDoNothing();
    return NextResponse.json({ ok: true });
  }

  /* ------------------------------------------------------------ roles */
  if (kind === "role") {
    // Only the OWNER appoints or demotes administrators and moderators.
    if (actor.role !== "owner") {
      return NextResponse.json({ error: "Only the owner can change roles." }, { status: 403 });
    }
    const profileId = id(payload.profileId);
    const role = text(payload.role, 20);
    if (!profileId || !["student", "moderator", "admin"].includes(role)) {
      return NextResponse.json({ error: "Choose a valid role (student, moderator or admin)." }, { status: 400 });
    }
    const [target] = await db.select({ id: profiles.id, role: profiles.role }).from(profiles).where(eq(profiles.id, profileId)).limit(1);
    if (!target) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    if (target.role === "owner") {
      return NextResponse.json({ error: "The owner role cannot be changed here." }, { status: 400 });
    }
    await db.update(profiles).set({ role }).where(eq(profiles.id, profileId));
    await audit(actor.id, "role.change", "profiles", profileId, { from: target.role, to: role });
    return NextResponse.json({ ok: true, role });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") || "";
  const targetId = Number(url.searchParams.get("id"));
  const { profile, response } = await requireApiAdmin();
  if (response) return response;
  if (!Number.isInteger(targetId) || targetId < 1) {
    return NextResponse.json({ error: "Invalid id." }, { status: 400 });
  }

  if (kind === "unit") {
    // FK RESTRICT protects units with children/programmes; surface it nicely.
    const [childCount] = await db.select({ value: count() }).from(academicUnits).where(eq(academicUnits.parentId, targetId));
    const [programmeCount] = await db.select({ value: count() }).from(programmes).where(eq(programmes.departmentId, targetId));
    if (Number(childCount?.value) > 0 || Number(programmeCount?.value) > 0) {
      return NextResponse.json({ error: "This unit still has sub-units or programmes. Move or delete those first." }, { status: 409 });
    }
    await db.delete(academicUnits).where(eq(academicUnits.id, targetId));
    await audit(profile!.id, "unit.delete", "academic_units", targetId);
    return NextResponse.json({ ok: true });
  }

  if (kind === "requirement") {
    await db.delete(curriculumRequirements).where(eq(curriculumRequirements.id, targetId));
    await audit(profile!.id, "requirement.delete", "curriculum_requirements", targetId);
    return NextResponse.json({ ok: true });
  }

  if (kind === "level") {
    await db.delete(programmeLevels).where(eq(programmeLevels.id, targetId));
    await audit(profile!.id, "level.delete", "programme_levels", targetId);
    return NextResponse.json({ ok: true });
  }

  if (kind === "offering") {
    // Deleting an offering would cascade its enrolments — refuse when any exist.
    const [enrolled] = await db.select({ value: count() }).from(offeringEnrolments).where(eq(offeringEnrolments.offeringId, targetId));
    if (Number(enrolled?.value) > 0) {
      return NextResponse.json({ error: "Students are enrolled in this offering. Close or archive it instead of deleting." }, { status: 409 });
    }
    await db.delete(courseOfferings).where(eq(courseOfferings.id, targetId));
    await audit(profile!.id, "offering.delete", "course_offerings", targetId);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown delete target." }, { status: 400 });
}

/** Catalogue data for the admin console (single round trip). */
export async function GET() {
  const { response } = await requireApiAdmin();
  if (response) return response;
  const [units, programmeRows, levelRows, curriculumRows, termRows, offeringRows, courseRows, licenseRows] =
    await Promise.all([
      db.select().from(academicUnits).orderBy(academicUnits.name),
      db.select().from(programmes).orderBy(programmes.name),
      db.select().from(programmeLevels),
      db.select().from(curricula),
      db.select().from(academicTerms),
      db.select().from(courseOfferings),
      db.select({ id: courses.id, code: courses.code, title: courses.title }).from(courses).orderBy(courses.code),
      db.select().from(licenses).orderBy(licenses.name),
    ]);
  return NextResponse.json({
    units,
    programmes: programmeRows,
    levels: levelRows,
    curricula: curriculumRows,
    terms: termRows,
    offerings: offeringRows,
    courses: courseRows,
    licenses: licenseRows,
  });
}

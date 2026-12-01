import { and, asc, count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import {
  academicTerms,
  academicUnits,
  courseOfferings,
  courses,
  curricula,
  curriculumRequirements,
  materials,
  programmeLevels,
  programmes,
} from "@/db/schema";

/* ------------------------------------------------------- academic structure */

export type AcademicUnit = typeof academicUnits.$inferSelect;
export type Programme = typeof programmes.$inferSelect;

export async function getAcademicUnits() {
  return db
    .select()
    .from(academicUnits)
    .orderBy(asc(academicUnits.position), asc(academicUnits.name));
}

/** Published programmes only — the public catalogue never shows drafts. */
export async function getPublishedProgrammes() {
  return db
    .select()
    .from(programmes)
    .where(eq(programmes.published, true))
    .orderBy(asc(programmes.name));
}

export async function getAllProgrammes() {
  return db.select().from(programmes).orderBy(asc(programmes.name));
}

export async function getProgrammeBySlug(slug: string) {
  const rows = await db.select().from(programmes).where(eq(programmes.slug, slug)).limit(1);
  return rows[0] ?? null;
}

export async function getProgrammeLevels(programmeId: number) {
  return db
    .select()
    .from(programmeLevels)
    .where(eq(programmeLevels.programmeId, programmeId))
    .orderBy(asc(programmeLevels.rank));
}

/**
 * The university tree for discovery pages: every unit, plus the number of
 * PUBLISHED programmes under each unit (directly).
 */
export async function getUniversityTree() {
  const [units, programmeCounts] = await Promise.all([
    getAcademicUnits(),
    db
      .select({ departmentId: programmes.departmentId, value: count() })
      .from(programmes)
      .where(eq(programmes.published, true))
      .groupBy(programmes.departmentId),
  ]);
  const programmeCountByUnit = new Map(
    programmeCounts.map((row) => [row.departmentId, Number(row.value)]),
  );

  const byParent = new Map<number | null, AcademicUnit[]>();
  for (const unit of units) {
    const list = byParent.get(unit.parentId) ?? [];
    list.push(unit);
    byParent.set(unit.parentId, list);
  }

  /** Programmes under a unit including all descendants. */
  function totalProgrammes(unitId: number): number {
    let total = programmeCountByUnit.get(unitId) ?? 0;
    for (const child of byParent.get(unitId) ?? []) total += totalProgrammes(child.id);
    return total;
  }

  return { units, byParent, programmeCountByUnit, totalProgrammes };
}

/* ------------------------------------------------------------- curricula */

export async function getActiveCurriculum(programmeId: number) {
  const rows = await db
    .select()
    .from(curricula)
    .where(and(eq(curricula.programmeId, programmeId), eq(curricula.status, "active")))
    .orderBy(desc(curricula.id))
    .limit(1);
  return rows[0] ?? null;
}

export async function getCurriculaForProgramme(programmeId: number) {
  return db
    .select()
    .from(curricula)
    .where(eq(curricula.programmeId, programmeId))
    .orderBy(desc(curricula.id));
}

/** Requirement rows + course details for one curriculum, ordered by level. */
export async function getCurriculumCourses(curriculumId: number) {
  return db
    .select({ requirement: curriculumRequirements, course: courses })
    .from(curriculumRequirements)
    .innerJoin(courses, eq(curriculumRequirements.courseId, courses.id))
    .where(eq(curriculumRequirements.curriculumId, curriculumId))
    .orderBy(
      asc(curriculumRequirements.levelRank),
      asc(curriculumRequirements.semester),
      asc(courses.code),
    );
}

/**
 * For a COURSE: which programmes require it, and how (compulsory/elective),
 * considering only ACTIVE curricula of PUBLISHED programmes.
 */
export async function getProgrammesRequiringCourse(courseId: number) {
  return db
    .select({
      programme: programmes,
      requirement: curriculumRequirements.requirement,
      levelRank: curriculumRequirements.levelRank,
      electiveGroup: curriculumRequirements.electiveGroup,
      curriculumVersion: curricula.versionLabel,
    })
    .from(curriculumRequirements)
    .innerJoin(curricula, eq(curriculumRequirements.curriculumId, curricula.id))
    .innerJoin(programmes, eq(curricula.programmeId, programmes.id))
    .where(
      and(
        eq(curriculumRequirements.courseId, courseId),
        eq(curricula.status, "active"),
        eq(programmes.published, true),
      ),
    )
    .orderBy(asc(programmes.name));
}

/* ----------------------------------------------------- terms and offerings */

export async function getAcademicTerms() {
  return db
    .select()
    .from(academicTerms)
    .orderBy(desc(academicTerms.academicYear), desc(academicTerms.id));
}

export async function getCurrentTerm() {
  const rows = await db
    .select()
    .from(academicTerms)
    .where(eq(academicTerms.isCurrent, true))
    .orderBy(desc(academicTerms.id))
    .limit(1);
  return rows[0] ?? null;
}

/** All offerings of one course across terms (newest term first). */
export async function getOfferingsForCourse(courseId: number) {
  return db
    .select({ offering: courseOfferings, term: academicTerms })
    .from(courseOfferings)
    .innerJoin(academicTerms, eq(courseOfferings.termId, academicTerms.id))
    .where(eq(courseOfferings.courseId, courseId))
    .orderBy(desc(academicTerms.academicYear), asc(courseOfferings.sectionLabel));
}

/** Open offerings of the current term for a set of courses. */
export async function getOpenOfferings(courseIds?: number[]) {
  const clauses = [eq(academicTerms.isCurrent, true), eq(courseOfferings.status, "open")];
  if (courseIds && courseIds.length > 0) clauses.push(inArray(courseOfferings.courseId, courseIds));
  if (courseIds && courseIds.length === 0) return [];
  return db
    .select({ offering: courseOfferings, term: academicTerms })
    .from(courseOfferings)
    .innerJoin(academicTerms, eq(courseOfferings.termId, academicTerms.id))
    .where(and(...clauses))
    .orderBy(asc(courseOfferings.courseId), asc(courseOfferings.sectionLabel));
}

/* ------------------------------------------------------- student academics */

import { offeringEnrolments, profiles } from "@/db/schema";

/** Academic identity of one student + programme details for display. */
export async function getProfileAcademic(profileId: number) {
  const rows = await db
    .select({
      programmeId: profiles.programmeId,
      curriculumId: profiles.curriculumId,
      levelRank: profiles.levelRank,
      entryYear: profiles.entryYear,
      programmeName: programmes.name,
      programmeSlug: programmes.slug,
    })
    .from(profiles)
    .leftJoin(programmes, eq(profiles.programmeId, programmes.id))
    .where(eq(profiles.id, profileId))
    .limit(1);
  return rows[0] ?? null;
}

/** The student's offering enrolments with term + course context. */
export async function getMyOfferingEnrolments(profileId: number) {
  return db
    .select({
      enrolment: offeringEnrolments,
      offering: courseOfferings,
      term: academicTerms,
      course: courses,
    })
    .from(offeringEnrolments)
    .innerJoin(courseOfferings, eq(offeringEnrolments.offeringId, courseOfferings.id))
    .innerJoin(academicTerms, eq(courseOfferings.termId, academicTerms.id))
    .innerJoin(courses, eq(courseOfferings.courseId, courses.id))
    .where(eq(offeringEnrolments.profileId, profileId))
    .orderBy(desc(academicTerms.academicYear), asc(courses.code));
}

/**
 * Offerings relevant to a student: open offerings in the CURRENT term for
 * courses their curriculum requires at their level.
 */
export async function getRecommendedOfferings(curriculumId: number, levelRank: number) {
  return db
    .select({
      offering: courseOfferings,
      term: academicTerms,
      course: courses,
      requirement: curriculumRequirements.requirement,
      electiveGroup: curriculumRequirements.electiveGroup,
    })
    .from(curriculumRequirements)
    .innerJoin(courses, eq(curriculumRequirements.courseId, courses.id))
    .innerJoin(courseOfferings, eq(courseOfferings.courseId, courses.id))
    .innerJoin(
      academicTerms,
      and(eq(courseOfferings.termId, academicTerms.id), eq(academicTerms.isCurrent, true)),
    )
    .where(
      and(
        eq(curriculumRequirements.curriculumId, curriculumId),
        eq(curriculumRequirements.levelRank, levelRank),
        eq(courseOfferings.status, "open"),
      ),
    )
    .orderBy(asc(courses.code), asc(courseOfferings.sectionLabel));
}

/* ------------------------------------------------------------------ search */

/** University-wide academic search: programmes, departments, courses, materials. */
export async function searchAcademics(query: string) {
  const term = `%${query}%`;
  const [unitHits, programmeHits, courseHits, materialHits] = await Promise.all([
    db
      .select()
      .from(academicUnits)
      .where(ilike(academicUnits.name, term))
      .orderBy(asc(academicUnits.name))
      .limit(10),
    db
      .select()
      .from(programmes)
      .where(and(eq(programmes.published, true), ilike(programmes.name, term)))
      .orderBy(asc(programmes.name))
      .limit(10),
    db
      .select()
      .from(courses)
      .where(or(ilike(courses.code, term), ilike(courses.title, term)))
      .orderBy(asc(courses.code))
      .limit(10),
    db
      .select({ material: materials, courseCode: courses.code })
      .from(materials)
      .innerJoin(courses, eq(materials.courseId, courses.id))
      .where(and(eq(materials.published, true), ilike(materials.title, term)))
      .orderBy(desc(materials.createdAt))
      .limit(10),
  ]);
  return { units: unitHits, programmes: programmeHits, courses: courseHits, materials: materialHits };
}

/* ------------------------------------------------------------------- stats */

export async function getUniversityStats() {
  const [collegeCount] = await db
    .select({ value: count() })
    .from(academicUnits)
    .where(inArray(academicUnits.kind, ["college", "school", "faculty", "institute"]));
  const [departmentCount] = await db
    .select({ value: count() })
    .from(academicUnits)
    .where(eq(academicUnits.kind, "department"));
  const [programmeCount] = await db
    .select({ value: count() })
    .from(programmes)
    .where(eq(programmes.published, true));
  const [offeringCount] = await db.select({ value: count() }).from(courseOfferings);
  return {
    colleges: collegeCount?.value ?? 0,
    departments: departmentCount?.value ?? 0,
    programmes: programmeCount?.value ?? 0,
    offerings: offeringCount?.value ?? 0,
  };
}

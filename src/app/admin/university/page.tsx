import { redirect } from "next/navigation";
import { asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { AdminNav } from "@/components/admin/nav";
import {
  CurriculumForm,
  CurriculumStatusButton,
  LevelForm,
  LicenseForm,
  LicenseGrantForm,
  MaterialLicenseForm,
  OfferingEnrolmentForm,
  OfferingForm,
  OfferingStatusSelect,
  ProgrammeForm,
  ProgrammePublishToggle,
  RequirementDeleteButton,
  RequirementForm,
  RoleSelect,
  TermCurrentButton,
  TermForm,
  UnitForm,
} from "@/components/admin/university-forms";
import { isAdminProfile, getSessionProfile } from "@/lib/admin-guard";
import { db } from "@/db";
import {
  academicTerms,
  academicUnits,
  courseOfferings,
  courses,
  curricula,
  curriculumRequirements,
  licenses,
  offeringEnrolments,
  profiles,
  programmeLevels,
  programmes,
} from "@/db/schema";

export const dynamic = "force-dynamic";

export const metadata = { title: "University structure" };

export default async function AdminUniversityPage() {
  const profile = await getSessionProfile();
  if (!profile) redirect("/login?next=/admin/university");
  if (!(await isAdminProfile(profile))) redirect("/dashboard");
  const viewerIsOwner = profile.role === "owner";

  const [units, programmeRows, levelRows, curriculumRows, requirementRows, termRows, offeringRows, courseRows, licenseRows, staffRows] =
    await Promise.all([
      db.select().from(academicUnits).orderBy(asc(academicUnits.name)),
      db.select().from(programmes).orderBy(asc(programmes.name)),
      db.select().from(programmeLevels).orderBy(asc(programmeLevels.programmeId), asc(programmeLevels.rank)),
      db.select().from(curricula).orderBy(desc(curricula.id)),
      db
        .select({ requirement: curriculumRequirements, courseCode: courses.code })
        .from(curriculumRequirements)
        .innerJoin(courses, eq(curriculumRequirements.courseId, courses.id))
        .orderBy(asc(curriculumRequirements.curriculumId), asc(curriculumRequirements.levelRank), asc(courses.code)),
      db.select().from(academicTerms).orderBy(desc(academicTerms.academicYear), desc(academicTerms.id)),
      db
        .select({
          offering: courseOfferings,
          courseCode: courses.code,
          enrolled: sql<number>`(select count(*)::int from ${offeringEnrolments} oe where oe.offering_id = ${courseOfferings.id})`,
        })
        .from(courseOfferings)
        .innerJoin(courses, eq(courseOfferings.courseId, courses.id))
        .orderBy(desc(courseOfferings.id)),
      db.select({ id: courses.id, code: courses.code }).from(courses).orderBy(asc(courses.code)),
      db.select().from(licenses).orderBy(asc(licenses.name)),
      db
        .select({ id: profiles.id, displayName: profiles.displayName, email: profiles.email, role: profiles.role })
        .from(profiles)
        .where(inArray(profiles.role, ["owner", "admin", "moderator"]))
        .orderBy(asc(profiles.id)),
    ]);

  const unitName = new Map(units.map((unit) => [unit.id, unit.name]));
  const programmeName = new Map(programmeRows.map((programme) => [programme.id, programme.name]));
  const termLabel = new Map(termRows.map((term) => [term.id, `${term.name} ${term.academicYear}`]));
  const departments = units.filter((unit) => unit.kind === "department" || unit.kind === "unit");
  const curriculumLabel = new Map(
    curriculumRows.map((row) => [row.id, `${programmeName.get(row.programmeId) ?? "?"} · ${row.versionLabel}`]),
  );
  const levelsByProgramme = new Map<number, typeof levelRows>();
  for (const level of levelRows) {
    const list = levelsByProgramme.get(level.programmeId) ?? [];
    list.push(level);
    levelsByProgramme.set(level.programmeId, list);
  }
  const requirementsByCurriculum = new Map<number, typeof requirementRows>();
  for (const row of requirementRows) {
    const list = requirementsByCurriculum.get(row.requirement.curriculumId) ?? [];
    list.push(row);
    requirementsByCurriculum.set(row.requirement.curriculumId, list);
  }

  const card = "rounded-3xl border border-white/10 bg-white/[0.03] p-6";

  return (
    <div className="space-y-8 pt-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400/90">University</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Academic structure</h1>
          <p className="mt-2 max-w-xl text-sm text-slate-400">
            Colleges, departments, programmes, curricula, terms and offerings. Only verified,
            official academic information should be entered here — programmes stay as drafts
            until you publish them.
          </p>
        </div>
        <AdminNav />
      </header>

      {/* Units */}
      <section className={card}>
        <h2 className="text-lg font-semibold text-white">Colleges, schools &amp; departments</h2>
        <p className="mt-1 text-xs text-slate-500">
          The structure is a tree: college → school/faculty → department.
        </p>
        <div className="mt-4"><UnitForm units={units} /></div>
        {units.length > 0 ? (
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {units.map((unit) => (
              <li key={unit.id} className="rounded-xl border border-white/10 bg-canvas/40 px-3 py-2 text-sm">
                <span className="mr-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{unit.kind}</span>
                <span className="text-slate-100">{unit.name}</span>
                {unit.parentId ? (
                  <span className="mt-0.5 block text-[11px] text-slate-500">in {unitName.get(unit.parentId)}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* Programmes */}
      <section className={card}>
        <h2 className="text-lg font-semibold text-white">Programmes &amp; levels</h2>
        <div className="mt-4 space-y-4">
          <ProgrammeForm departments={departments.map((d) => ({ id: d.id, name: d.name }))} />
          <LevelForm programmes={programmeRows.map((p) => ({ id: p.id, name: p.name }))} />
        </div>
        {programmeRows.length > 0 ? (
          <ul className="mt-5 space-y-2">
            {programmeRows.map((programme) => (
              <li key={programme.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-canvas/40 px-3 py-2">
                <span className="min-w-0">
                  <span className="text-sm font-medium text-slate-100">{programme.name}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    {unitName.get(programme.departmentId)} · {programme.degreeType}
                    {(levelsByProgramme.get(programme.id) ?? []).length > 0
                      ? ` · levels: ${(levelsByProgramme.get(programme.id) ?? []).map((level) => level.label).join(", ")}`
                      : " · no levels defined yet"}
                  </span>
                </span>
                <ProgrammePublishToggle programmeId={programme.id} published={programme.published} />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* Curricula */}
      <section className={card}>
        <h2 className="text-lg font-semibold text-white">Curriculum versions &amp; course requirements</h2>
        <p className="mt-1 text-xs text-slate-500">
          Whether a course is compulsory or elective is defined here, per programme and
          curriculum version — never globally on the course.
        </p>
        <div className="mt-4 space-y-4">
          <CurriculumForm programmes={programmeRows.map((p) => ({ id: p.id, name: p.name }))} />
          <RequirementForm
            curricula={curriculumRows.map((row) => ({ id: row.id, label: curriculumLabel.get(row.id) ?? String(row.id) }))}
            courses={courseRows}
          />
        </div>
        {curriculumRows.length > 0 ? (
          <div className="mt-5 space-y-3">
            {curriculumRows.map((curriculum) => (
              <div key={curriculum.id} className="rounded-xl border border-white/10 bg-canvas/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-100">
                    {curriculumLabel.get(curriculum.id)}
                    <span className="ml-2 text-[11px] text-slate-500">from {curriculum.effectiveFromYear}</span>
                  </p>
                  <CurriculumStatusButton curriculumId={curriculum.id} status={curriculum.status} />
                </div>
                {(requirementsByCurriculum.get(curriculum.id) ?? []).length > 0 ? (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {(requirementsByCurriculum.get(curriculum.id) ?? []).map(({ requirement, courseCode }) => (
                      <li key={requirement.id} className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-2 py-1 text-[11px] text-slate-300 ring-1 ring-white/10">
                        <span className="font-mono">{courseCode}</span>
                        <span className={requirement.requirement === "compulsory" ? "text-emerald-300" : "text-sky-300"}>
                          {requirement.requirement}
                        </span>
                        <span className="text-slate-500">L{requirement.levelRank * 100}</span>
                        <RequirementDeleteButton requirementId={requirement.id} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[11px] text-slate-500">No courses attached yet.</p>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Terms */}
      <section className={card}>
        <h2 className="text-lg font-semibold text-white">Academic years &amp; terms</h2>
        <div className="mt-4"><TermForm /></div>
        {termRows.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {termRows.map((term) => (
              <li key={term.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-canvas/40 px-3 py-2">
                <span className="text-sm text-slate-100">
                  {term.name} · {term.academicYear}
                  <span className="ml-2 text-[11px] text-slate-500">
                    {term.teachingWeeks} weeks{term.startsOn ? ` · ${term.startsOn} → ${term.endsOn ?? "?"}` : ""}
                  </span>
                </span>
                <TermCurrentButton termId={term.id} isCurrent={term.isCurrent} />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* Offerings */}
      <section className={card}>
        <h2 className="text-lg font-semibold text-white">Course offerings</h2>
        <p className="mt-1 text-xs text-slate-500">
          An offering is one course taught in one term (section, campus, lecturer).
          Enrolments, schedules and section-specific resources hang off offerings.
        </p>
        <div className="mt-4">
          <OfferingForm
            courses={courseRows}
            terms={termRows.map((term) => ({ id: term.id, label: `${term.name} ${term.academicYear}` }))}
          />
        </div>
        {offeringRows.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {offeringRows.map(({ offering, courseCode, enrolled }) => (
              <li key={offering.id} className="rounded-xl border border-white/10 bg-canvas/40 px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-slate-100">
                    <span className="font-mono text-emerald-300">{courseCode}</span> · Sec {offering.sectionLabel} ·{" "}
                    {termLabel.get(offering.termId)}
                    <span className="ml-2 text-[11px] text-slate-500">
                      {offering.campus} · {enrolled} enrolled
                      {offering.lecturerName ? ` · ${offering.lecturerName}` : ""}
                    </span>
                  </span>
                  <OfferingStatusSelect offeringId={offering.id} status={offering.status} />
                </div>
                <div className="mt-2">
                  <OfferingEnrolmentForm offeringId={offering.id} />
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* Licences */}
      <section className={card}>
        <h2 className="text-lg font-semibold text-white">Licences (restricted access)</h2>
        <p className="mt-1 text-xs text-slate-500">
          Materials set to “Licensed” open only for students holding an attached licence.
          Set a material&apos;s access level from Materials → Edit; attach licences here
          using the material&apos;s ID.
        </p>
        <div className="mt-4 space-y-4">
          <LicenseForm />
          {licenseRows.length > 0 ? (
            <>
              <LicenseGrantForm licenses={licenseRows.map((l) => ({ id: l.id, name: l.name }))} />
              <MaterialLicenseForm licenses={licenseRows.map((l) => ({ id: l.id, name: l.name }))} />
            </>
          ) : null}
        </div>
      </section>

      {/* Roles */}
      <section className={card}>
        <h2 className="text-lg font-semibold text-white">Administrators &amp; moderators</h2>
        <p className="mt-1 text-xs text-slate-500">
          {viewerIsOwner
            ? "As the owner you can appoint admins and moderators. Promote any account from the Students page; current staff are listed here."
            : "Only the owner can change roles. Current staff are listed here."}
        </p>
        <ul className="mt-4 space-y-2">
          {staffRows.map((account) => (
            <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-canvas/40 px-3 py-2">
              <span className="min-w-0">
                <span className="text-sm font-medium text-slate-100">{account.displayName}</span>
                <span className="ml-2 text-xs text-slate-500">{account.email}</span>
              </span>
              <RoleSelect profileId={account.id} role={account.role} viewerIsOwner={viewerIsOwner} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

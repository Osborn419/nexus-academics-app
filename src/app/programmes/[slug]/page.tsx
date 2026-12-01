import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, GraduationCap } from "lucide-react";
import {
  getActiveCurriculum,
  getCurriculumCourses,
  getProgrammeBySlug,
  getProgrammeLevels,
} from "@/lib/academics";
import { db } from "@/db";
import { academicUnits } from "@/db/schema";
import { eq } from "drizzle-orm";
import { slugify } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const programme = await getProgrammeBySlug(slug);
  if (!programme || !programme.published) return { title: "Programme not found" };
  return { title: programme.name, description: programme.description };
}

export default async function ProgrammePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const programme = await getProgrammeBySlug(slug);
  // Unpublished programmes stay invisible to the public catalogue.
  if (!programme || !programme.published) notFound();

  const [levels, curriculum, departmentRows] = await Promise.all([
    getProgrammeLevels(programme.id),
    getActiveCurriculum(programme.id),
    db.select().from(academicUnits).where(eq(academicUnits.id, programme.departmentId)).limit(1),
  ]);
  const department = departmentRows[0] ?? null;
  const rows = curriculum ? await getCurriculumCourses(curriculum.id) : [];

  const levelLabel = new Map(levels.map((level) => [level.rank, level.label]));
  const byLevel = new Map<number, typeof rows>();
  for (const row of rows) {
    const list = byLevel.get(row.requirement.levelRank) ?? [];
    list.push(row);
    byLevel.set(row.requirement.levelRank, list);
  }
  const levelRanks = [...byLevel.keys()].sort((a, b) => a - b);

  return (
    <div className="space-y-10 pt-6">
      <Link
        href="/programmes"
        className="inline-flex items-center gap-1.5 text-sm text-slate-400 transition hover:text-emerald-300"
      >
        <ArrowLeft className="h-4 w-4" /> All programmes
      </Link>

      <header className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 font-medium text-emerald-300">
            {programme.degreeType === "postgraduate" ? "Postgraduate" : "Undergraduate"}
          </span>
          {department ? (
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-slate-300">
              {department.name}
            </span>
          ) : null}
          {programme.durationYears ? (
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-slate-300">
              {programme.durationYears} years
            </span>
          ) : null}
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          {programme.name}
        </h1>
        {programme.description ? (
          <p className="mt-3 text-base leading-relaxed text-slate-400">{programme.description}</p>
        ) : null}
        {curriculum ? (
          <p className="mt-3 text-xs text-slate-500">
            Curriculum version: {curriculum.versionLabel} · effective from {curriculum.effectiveFromYear}
          </p>
        ) : null}
      </header>

      {levelRanks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/12 p-12 text-center">
          <GraduationCap className="mx-auto h-8 w-8 text-slate-600" />
          <p className="mt-3 text-sm text-slate-400">
            The course requirements for this programme are being prepared by the academic team.
          </p>
        </div>
      ) : (
        levelRanks.map((rank) => {
          const items = byLevel.get(rank) ?? [];
          const compulsory = items.filter((row) => row.requirement.requirement === "compulsory");
          const electives = items.filter((row) => row.requirement.requirement !== "compulsory");
          return (
            <section key={rank}>
              <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-white">
                <BookOpen className="h-5 w-5 text-emerald-300" />
                {levelLabel.get(rank) ?? `Year ${rank}`}
              </h2>

              {compulsory.length > 0 ? (
                <div className="mt-4">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
                    Compulsory courses
                  </h3>
                  <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                    {compulsory.map(({ requirement, course }) => (
                      <li key={requirement.id}>
                        <Link
                          href={`/courses/${slugify(course.code)}`}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-white/20 hover:bg-white/[0.055]"
                        >
                          <span className="min-w-0">
                            <span className="font-mono text-xs text-emerald-300">{course.code}</span>
                            <span className="mt-0.5 block truncate font-semibold text-slate-100">
                              {course.title}
                            </span>
                            <span className="mt-0.5 block text-xs text-slate-500">
                              {requirement.creditsOverride ?? course.credits} credits
                              {requirement.semester ? ` · Semester ${requirement.semester}` : ""}
                            </span>
                          </span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-slate-500" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {electives.length > 0 ? (
                <div className="mt-5 rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
                    Electives
                    {electives[0].requirement.electiveGroup
                      ? ` — ${electives[0].requirement.electiveGroup}`
                      : ""}
                  </h3>
                  {electives[0].requirement.minGroupCredits ? (
                    <p className="mt-1 text-xs text-slate-500">
                      Choose at least {electives[0].requirement.minGroupCredits} credits from this group.
                    </p>
                  ) : null}
                  <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                    {electives.map(({ requirement, course }) => (
                      <li key={requirement.id}>
                        <Link
                          href={`/courses/${slugify(course.code)}`}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-canvas/40 p-4 transition hover:border-white/20 hover:bg-white/[0.055]"
                        >
                          <span className="min-w-0">
                            <span className="font-mono text-xs text-sky-300">{course.code}</span>
                            <span className="mt-0.5 block truncate font-semibold text-slate-100">
                              {course.title}
                            </span>
                            <span className="mt-0.5 block text-xs text-slate-500">
                              {requirement.creditsOverride ?? course.credits} credits
                            </span>
                          </span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-slate-500" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          );
        })
      )}
    </div>
  );
}

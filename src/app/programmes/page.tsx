import Link from "next/link";
import {
  ArrowRight,
  Building2,
  FileStack,
  GraduationCap,
  Landmark,
  Layers,
  Search,
} from "lucide-react";
import {
  getUniversityTree,
  getPublishedProgrammes,
  getUniversityStats,
  searchAcademics,
} from "@/lib/academics";
import { slugify } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Programmes & departments",
  description:
    "Explore colleges, departments and degree programmes across the university, and search the whole academic catalogue.",
};

const KIND_LABEL: Record<string, string> = {
  college: "College",
  school: "School",
  faculty: "Faculty",
  institute: "Institute",
  department: "Department",
  unit: "Unit",
};

export default async function ProgrammesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const query = q?.trim() || "";

  const [tree, programmes, stats, results] = await Promise.all([
    getUniversityTree(),
    getPublishedProgrammes(),
    getUniversityStats(),
    query ? searchAcademics(query) : Promise.resolve(null),
  ]);

  const roots = tree.byParent.get(null) ?? [];
  const programmesByDepartment = new Map<number, typeof programmes>();
  for (const programme of programmes) {
    const list = programmesByDepartment.get(programme.departmentId) ?? [];
    list.push(programme);
    programmesByDepartment.set(programme.departmentId, list);
  }

  const statCards = [
    { label: "Colleges & schools", value: stats.colleges, icon: Landmark },
    { label: "Departments", value: stats.departments, icon: Building2 },
    { label: "Programmes", value: stats.programmes, icon: GraduationCap },
    { label: "Course offerings", value: stats.offerings, icon: Layers },
  ];

  return (
    <div className="space-y-10 pt-6">
      <header className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400/90">
          Academic catalogue
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          Programmes &amp; departments
        </h1>
        <p className="mt-3 text-base leading-relaxed text-slate-400">
          Explore the university&apos;s colleges, departments and degree programmes, or
          search the whole catalogue — programmes, courses and learning materials.
        </p>
      </header>

      {/* University-wide search */}
      <form method="get" className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            name="q"
            defaultValue={query}
            placeholder="Search programmes, departments, courses, materials…"
            className="w-full rounded-xl border border-white/12 bg-canvas/70 py-2.5 pl-10 pr-4 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/20"
          />
        </div>
      </form>

      {results ? (
        <section className="space-y-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-white">
              Results for “{query}”
            </h2>
            <Link href="/programmes" className="text-sm font-medium text-emerald-300 hover:text-emerald-200">
              Clear search
            </Link>
          </div>

          {results.programmes.length === 0 &&
          results.units.length === 0 &&
          results.courses.length === 0 &&
          results.materials.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/12 p-10 text-center text-sm text-slate-400">
              Nothing matched that search across programmes, departments, courses or materials.
            </div>
          ) : null}

          {results.programmes.length > 0 ? (
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Programmes</h3>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {results.programmes.map((programme) => (
                  <li key={programme.id}>
                    <Link
                      href={`/programmes/${programme.slug}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-white/20 hover:bg-white/[0.055]"
                    >
                      <span className="flex items-center gap-3">
                        <GraduationCap className="h-5 w-5 shrink-0 text-emerald-300" />
                        <span className="font-semibold text-slate-100">{programme.name}</span>
                      </span>
                      <ArrowRight className="h-4 w-4 text-slate-500" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {results.units.length > 0 ? (
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Colleges &amp; departments</h3>
              <ul className="mt-3 flex flex-wrap gap-2">
                {results.units.map((unit) => (
                  <li key={unit.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-slate-200">
                    <span className="mr-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {KIND_LABEL[unit.kind] ?? unit.kind}
                    </span>
                    {unit.name}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {results.courses.length > 0 ? (
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Courses</h3>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {results.courses.map((course) => (
                  <li key={course.id}>
                    <Link
                      href={`/courses/${slugify(course.code)}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-white/20 hover:bg-white/[0.055]"
                    >
                      <span className="min-w-0">
                        <span className="font-mono text-xs text-emerald-300">{course.code}</span>
                        <span className="mt-0.5 block truncate font-semibold text-slate-100">{course.title}</span>
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-500" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {results.materials.length > 0 ? (
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Materials</h3>
              <ul className="mt-3 space-y-2">
                {results.materials.map(({ material, courseCode }) => (
                  <li key={material.id}>
                    <Link
                      href={`/materials/${material.id}`}
                      className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 transition hover:border-white/20 hover:bg-white/[0.055]"
                    >
                      <FileStack className="h-4 w-4 shrink-0 text-sky-300" />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-100">
                        {material.title}
                      </span>
                      <span className="shrink-0 rounded-md bg-white/5 px-2 py-0.5 font-mono text-[11px] text-slate-400">
                        {courseCode}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Genuine database statistics */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {statCards.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <stat.icon className="h-4 w-4 text-emerald-400/80" />
            <p className="mt-2 text-2xl font-semibold text-white">{stat.value}</p>
            <p className="text-xs text-slate-400">{stat.label}</p>
          </div>
        ))}
      </section>

      {/* University tree */}
      <section className="space-y-6">
        {roots.map((root) => (
          <div key={root.id} className="space-y-4">
            <div className="flex items-center gap-2">
              <Landmark className="h-5 w-5 text-emerald-300" />
              <h2 className="text-xl font-semibold tracking-tight text-white">{root.name}</h2>
            </div>
            {(tree.byParent.get(root.id) ?? []).map((college) => {
              const departments = tree.byParent.get(college.id) ?? [];
              const directProgrammes = programmesByDepartment.get(college.id) ?? [];
              return (
                <div key={college.id} className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        {KIND_LABEL[college.kind] ?? college.kind}
                      </p>
                      <h3 className="mt-0.5 text-lg font-semibold text-white">{college.name}</h3>
                    </div>
                    <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-300">
                      {tree.totalProgrammes(college.id)} programme{tree.totalProgrammes(college.id) === 1 ? "" : "s"}
                    </span>
                  </div>

                  {college.description ? (
                    <p className="mt-2 text-sm text-slate-400">{college.description}</p>
                  ) : null}

                  {departments.length > 0 ? (
                    <div className="mt-5 grid gap-4 sm:grid-cols-2">
                      {departments.map((department) => {
                        const deptProgrammes = programmesByDepartment.get(department.id) ?? [];
                        return (
                          <div key={department.id} className="rounded-2xl border border-white/10 bg-canvas/40 p-4">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              {KIND_LABEL[department.kind] ?? department.kind}
                            </p>
                            <p className="mt-0.5 font-semibold text-slate-100">{department.name}</p>
                            {deptProgrammes.length > 0 ? (
                              <ul className="mt-3 space-y-2">
                                {deptProgrammes.map((programme) => (
                                  <li key={programme.id}>
                                    <Link
                                      href={`/programmes/${programme.slug}`}
                                      className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm font-medium text-slate-100 ring-1 ring-white/10 transition hover:bg-white/10"
                                    >
                                      {programme.name}
                                      <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
                                    </Link>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="mt-3 text-xs text-slate-500">
                                Programme details for this department are coming soon.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  {directProgrammes.length > 0 ? (
                    <ul className="mt-4 space-y-2">
                      {directProgrammes.map((programme) => (
                        <li key={programme.id}>
                          <Link
                            href={`/programmes/${programme.slug}`}
                            className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm font-medium text-slate-100 ring-1 ring-white/10 transition hover:bg-white/10"
                          >
                            {programme.name}
                            <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}

        {roots.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/12 p-12 text-center text-sm text-slate-400">
            The academic catalogue is being prepared. Check back soon.
          </div>
        ) : null}
      </section>
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { roleLabel } from "@/lib/roles";

/** Shared plumbing for the university administration forms. */
function usePost() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function post(kind: string, body: Record<string, unknown>, method: "POST" | "DELETE" = "POST") {
    setBusy(true);
    setError("");
    setDone(false);
    try {
      const url =
        method === "DELETE"
          ? `/api/admin/academics?kind=${kind}&id=${String(body.id)}`
          : `/api/admin/academics?kind=${kind}`;
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "DELETE" ? undefined : JSON.stringify(body),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "The change could not be saved.");
      setDone(true);
      router.refresh();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { post, busy, error, done };
}

const inputClass =
  "w-full rounded-lg border border-white/15 bg-canvas/80 px-3 py-2 text-sm text-white outline-none focus:border-emerald-400/60";
const buttonClass =
  "inline-flex items-center gap-1.5 rounded-lg bg-emerald-400/15 px-3 py-2 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-400/30 transition hover:bg-emerald-400/25 disabled:opacity-50";

function FormShell({
  onSubmit,
  busy,
  error,
  done,
  children,
  submitLabel,
}: {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  error: string;
  done: boolean;
  children: ReactNode;
  submitLabel: string;
}) {
  return (
    <form onSubmit={onSubmit} className="space-y-2">
      {children}
      {error ? <p role="alert" className="text-xs text-rose-300">{error}</p> : null}
      {done ? <p role="status" className="text-xs text-emerald-300">Saved.</p> : null}
      <button type="submit" disabled={busy} className={buttonClass}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} {submitLabel}
      </button>
    </form>
  );
}

/* ------------------------------------------------------------------ units */

export function UnitForm({ units }: { units: { id: number; name: string; kind: string }[] }) {
  const { post, busy, error, done } = usePost();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("college");
  const [parentId, setParentId] = useState("");

  return (
    <FormShell
      submitLabel="Add unit"
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("unit", { name, kind, parentId: parentId ? Number(parentId) : null }).then((ok) => {
          if (ok) setName("");
        });
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Official name (e.g. College of Humanities)" className={inputClass} required />
      <div className="grid grid-cols-2 gap-2">
        <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputClass} aria-label="Unit type">
          <option value="college">College</option>
          <option value="school">School</option>
          <option value="faculty">Faculty</option>
          <option value="institute">Institute</option>
          <option value="department">Department</option>
          <option value="unit">Other unit</option>
        </select>
        <select value={parentId} onChange={(e) => setParentId(e.target.value)} className={inputClass} aria-label="Parent unit">
          <option value="">No parent (top level)</option>
          {units.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.name}
            </option>
          ))}
        </select>
      </div>
    </FormShell>
  );
}

/* -------------------------------------------------------------- programmes */

export function ProgrammeForm({ departments }: { departments: { id: number; name: string }[] }) {
  const { post, busy, error, done } = usePost();
  const [name, setName] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [degreeType, setDegreeType] = useState("undergraduate");
  const [durationYears, setDurationYears] = useState("4");

  return (
    <FormShell
      submitLabel="Add programme"
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("programme", {
          name,
          departmentId: Number(departmentId),
          degreeType,
          durationYears: Number(durationYears) || null,
        }).then((ok) => {
          if (ok) setName("");
        });
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Programme name (e.g. BSc Computer Science)" className={inputClass} required />
      <div className="grid grid-cols-3 gap-2">
        <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputClass} required aria-label="Department">
          <option value="">Department…</option>
          {departments.map((dept) => (
            <option key={dept.id} value={dept.id}>
              {dept.name}
            </option>
          ))}
        </select>
        <select value={degreeType} onChange={(e) => setDegreeType(e.target.value)} className={inputClass} aria-label="Degree type">
          <option value="undergraduate">Undergraduate</option>
          <option value="postgraduate">Postgraduate</option>
          <option value="diploma">Diploma</option>
          <option value="certificate">Certificate</option>
        </select>
        <input type="number" min="1" max="8" value={durationYears} onChange={(e) => setDurationYears(e.target.value)} className={inputClass} aria-label="Duration (years)" placeholder="Years" />
      </div>
    </FormShell>
  );
}

export function ProgrammePublishToggle({ programmeId, published }: { programmeId: number; published: boolean }) {
  const { post, busy } = usePost();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void post("programme", { id: programmeId, published: !published })}
      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ring-1 transition disabled:opacity-50 ${
        published
          ? "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25 hover:bg-emerald-400/20"
          : "bg-white/5 text-slate-400 ring-white/10 hover:bg-white/10"
      }`}
    >
      {busy ? "…" : published ? "Published" : "Draft — publish?"}
    </button>
  );
}

export function LevelForm({ programmes }: { programmes: { id: number; name: string }[] }) {
  const { post, busy, error, done } = usePost();
  const [programmeId, setProgrammeId] = useState("");
  const [rank, setRank] = useState("1");
  const [label, setLabel] = useState("");
  return (
    <FormShell
      submitLabel="Add / rename level"
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("level", { programmeId: Number(programmeId), rank: Number(rank), label });
      }}
    >
      <div className="grid grid-cols-3 gap-2">
        <select value={programmeId} onChange={(e) => setProgrammeId(e.target.value)} className={inputClass} required aria-label="Programme">
          <option value="">Programme…</option>
          {programmes.map((programme) => (
            <option key={programme.id} value={programme.id}>
              {programme.name}
            </option>
          ))}
        </select>
        <input type="number" min="1" max="10" value={rank} onChange={(e) => setRank(e.target.value)} className={inputClass} aria-label="Rank" />
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (e.g. Level 100)" className={inputClass} required />
      </div>
    </FormShell>
  );
}

/* --------------------------------------------------------------- curricula */

export function CurriculumForm({ programmes }: { programmes: { id: number; name: string }[] }) {
  const { post, busy, error, done } = usePost();
  const [programmeId, setProgrammeId] = useState("");
  const [versionLabel, setVersionLabel] = useState("");
  const [effectiveFromYear, setEffectiveFromYear] = useState("");
  return (
    <FormShell
      submitLabel="Add curriculum version"
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("curriculum", { programmeId: Number(programmeId), versionLabel, effectiveFromYear });
      }}
    >
      <div className="grid grid-cols-3 gap-2">
        <select value={programmeId} onChange={(e) => setProgrammeId(e.target.value)} className={inputClass} required aria-label="Programme">
          <option value="">Programme…</option>
          {programmes.map((programme) => (
            <option key={programme.id} value={programme.id}>
              {programme.name}
            </option>
          ))}
        </select>
        <input value={versionLabel} onChange={(e) => setVersionLabel(e.target.value)} placeholder="Version (e.g. 2027 intake)" className={inputClass} required />
        <input value={effectiveFromYear} onChange={(e) => setEffectiveFromYear(e.target.value)} placeholder="From year (2027/2028)" className={inputClass} required />
      </div>
    </FormShell>
  );
}

export function CurriculumStatusButton({ curriculumId, status }: { curriculumId: number; status: string }) {
  const { post, busy } = usePost();
  if (status === "active") {
    return <span className="rounded-lg bg-emerald-400/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/25">Active</span>;
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void post("curriculum", { id: curriculumId, status: "active" })}
      className="rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300 ring-1 ring-white/10 hover:bg-white/10 disabled:opacity-50"
    >
      {busy ? "…" : `${status} — activate?`}
    </button>
  );
}

export function RequirementForm({
  curricula,
  courses,
}: {
  curricula: { id: number; label: string }[];
  courses: { id: number; code: string }[];
}) {
  const { post, busy, error, done } = usePost();
  const [curriculumId, setCurriculumId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [requirement, setRequirement] = useState("compulsory");
  const [levelRank, setLevelRank] = useState("1");
  const [semester, setSemester] = useState("");
  const [electiveGroup, setElectiveGroup] = useState("");
  return (
    <FormShell
      submitLabel="Set requirement"
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("requirement", {
          curriculumId: Number(curriculumId),
          courseId: Number(courseId),
          requirement,
          levelRank: Number(levelRank),
          semester: semester ? Number(semester) : null,
          electiveGroup: requirement === "compulsory" ? "" : electiveGroup,
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
        <select value={curriculumId} onChange={(e) => setCurriculumId(e.target.value)} className={inputClass} required aria-label="Curriculum">
          <option value="">Curriculum…</option>
          {curricula.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className={inputClass} required aria-label="Course">
          <option value="">Course…</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.code}
            </option>
          ))}
        </select>
        <select value={requirement} onChange={(e) => setRequirement(e.target.value)} className={inputClass} aria-label="Requirement">
          <option value="compulsory">Compulsory</option>
          <option value="elective">Elective</option>
          <option value="optional">Optional</option>
        </select>
        <input type="number" min="1" max="10" value={levelRank} onChange={(e) => setLevelRank(e.target.value)} className={inputClass} aria-label="Level rank" placeholder="Level rank" />
        <select value={semester} onChange={(e) => setSemester(e.target.value)} className={inputClass} aria-label="Semester">
          <option value="">Any semester</option>
          <option value="1">Semester 1</option>
          <option value="2">Semester 2</option>
        </select>
        {requirement !== "compulsory" ? (
          <input value={electiveGroup} onChange={(e) => setElectiveGroup(e.target.value)} className={inputClass} placeholder="Elective group (optional)" aria-label="Elective group" />
        ) : null}
      </div>
    </FormShell>
  );
}

export function RequirementDeleteButton({ requirementId }: { requirementId: number }) {
  const { post, busy } = usePost();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        if (window.confirm("Remove this course from the curriculum?")) {
          void post("requirement", { id: requirementId }, "DELETE");
        }
      }}
      className="rounded-lg bg-rose-400/10 p-1.5 text-rose-300 ring-1 ring-rose-400/25 hover:bg-rose-400/20 disabled:opacity-50"
      aria-label="Remove requirement"
    >
      <Trash2 className="h-3.5 w-3.5" />
    </button>
  );
}

/* ------------------------------------------------------- terms & offerings */

export function TermForm() {
  const { post, busy, error, done } = usePost();
  const [academicYear, setAcademicYear] = useState("");
  const [name, setName] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [teachingWeeks, setTeachingWeeks] = useState("13");
  return (
    <FormShell
      submitLabel="Add term"
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("term", { academicYear, name, startsOn: startsOn || null, endsOn: endsOn || null, teachingWeeks: Number(teachingWeeks) });
      }}
    >
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <input value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="2027/2028" className={inputClass} required aria-label="Academic year" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="First Semester" className={inputClass} required aria-label="Term name" />
        <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} className={inputClass} aria-label="Starts on" />
        <input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} className={inputClass} aria-label="Ends on" />
        <input type="number" min="1" max="30" value={teachingWeeks} onChange={(e) => setTeachingWeeks(e.target.value)} className={inputClass} aria-label="Teaching weeks" />
      </div>
    </FormShell>
  );
}

export function TermCurrentButton({ termId, isCurrent }: { termId: number; isCurrent: boolean }) {
  const { post, busy } = usePost();
  if (isCurrent) {
    return <span className="rounded-lg bg-emerald-400/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/25">Current term</span>;
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void post("term", { id: termId, isCurrent: true })}
      className="rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300 ring-1 ring-white/10 hover:bg-white/10 disabled:opacity-50"
    >
      {busy ? "…" : "Make current"}
    </button>
  );
}

export function OfferingForm({
  courses,
  terms,
}: {
  courses: { id: number; code: string }[];
  terms: { id: number; label: string }[];
}) {
  const { post, busy, error, done } = usePost();
  const [courseId, setCourseId] = useState("");
  const [termId, setTermId] = useState("");
  const [sectionLabel, setSectionLabel] = useState("A");
  const [campus, setCampus] = useState("Legon");
  const [lecturerName, setLecturerName] = useState("");
  return (
    <FormShell
      submitLabel="Add offering"
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("offering", { courseId: Number(courseId), termId: Number(termId), sectionLabel, campus, lecturerName });
      }}
    >
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className={inputClass} required aria-label="Course">
          <option value="">Course…</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.code}
            </option>
          ))}
        </select>
        <select value={termId} onChange={(e) => setTermId(e.target.value)} className={inputClass} required aria-label="Term">
          <option value="">Term…</option>
          {terms.map((term) => (
            <option key={term.id} value={term.id}>
              {term.label}
            </option>
          ))}
        </select>
        <input value={sectionLabel} onChange={(e) => setSectionLabel(e.target.value)} className={inputClass} aria-label="Section" placeholder="Section" />
        <input value={campus} onChange={(e) => setCampus(e.target.value)} className={inputClass} aria-label="Campus" placeholder="Campus" />
        <input value={lecturerName} onChange={(e) => setLecturerName(e.target.value)} className={inputClass} aria-label="Lecturer (optional)" placeholder="Lecturer (optional)" />
      </div>
    </FormShell>
  );
}

export function OfferingStatusSelect({ offeringId, status }: { offeringId: number; status: string }) {
  const { post, busy } = usePost();
  return (
    <select
      defaultValue={status}
      disabled={busy}
      onChange={(event) => void post("offering", { id: offeringId, status: event.target.value })}
      className="rounded-lg border border-white/15 bg-canvas/80 px-2 py-1 text-[11px] text-white outline-none disabled:opacity-50"
      aria-label="Offering status"
    >
      <option value="draft">Draft</option>
      <option value="open">Open</option>
      <option value="closed">Closed</option>
      <option value="archived">Archived</option>
    </select>
  );
}

export function OfferingEnrolmentForm({ offeringId }: { offeringId: number }) {
  const { post, busy, error, done } = usePost();
  const [email, setEmail] = useState("");
  const [remove, setRemove] = useState(false);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void post("offering-enrolment", { offeringId, email, remove }).then((ok) => {
          if (ok) setEmail("");
        });
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="student@st.ug.edu.gh"
        className="w-52 rounded-lg border border-white/15 bg-canvas/80 px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-400/60"
        required
        aria-label="Student email"
      />
      <label className="flex items-center gap-1 text-[11px] text-slate-400">
        <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} /> remove
      </label>
      <button type="submit" disabled={busy} className="rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 ring-1 ring-white/10 hover:bg-white/10 disabled:opacity-50">
        {busy ? "…" : remove ? "Remove student" : "Enrol student"}
      </button>
      {error ? <span className="text-[11px] text-rose-300">{error}</span> : null}
      {done ? <span className="text-[11px] text-emerald-300">Done.</span> : null}
    </form>
  );
}

/* ---------------------------------------------------------------- licences */

export function LicenseForm() {
  const { post, busy, error, done } = usePost();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  return (
    <FormShell
      submitLabel="Create licence"
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("license", { name, description }).then((ok) => {
          if (ok) {
            setName("");
            setDescription("");
          }
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Licence name (e.g. Past questions pack)" className={inputClass} required />
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className={inputClass} />
      </div>
    </FormShell>
  );
}

export function LicenseGrantForm({ licenses }: { licenses: { id: number; name: string }[] }) {
  const { post, busy, error, done } = usePost();
  const [licenseId, setLicenseId] = useState("");
  const [email, setEmail] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [revoke, setRevoke] = useState(false);
  return (
    <FormShell
      submitLabel={revoke ? "Revoke licence" : "Grant licence"}
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("license-grant", {
          licenseId: Number(licenseId),
          email,
          expiresAt: expiresAt || null,
          revoke,
        }).then((ok) => {
          if (ok) setEmail("");
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <select value={licenseId} onChange={(e) => setLicenseId(e.target.value)} className={inputClass} required aria-label="Licence">
          <option value="">Licence…</option>
          {licenses.map((license) => (
            <option key={license.id} value={license.id}>
              {license.name}
            </option>
          ))}
        </select>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Student email" className={inputClass} required aria-label="Student email" />
        <input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className={inputClass} aria-label="Expires (optional)" />
        <label className="flex items-center gap-2 text-xs text-slate-400">
          <input type="checkbox" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} /> Revoke instead
        </label>
      </div>
    </FormShell>
  );
}

export function MaterialLicenseForm({ licenses }: { licenses: { id: number; name: string }[] }) {
  const { post, busy, error, done } = usePost();
  const [materialId, setMaterialId] = useState("");
  const [licenseId, setLicenseId] = useState("");
  const [remove, setRemove] = useState(false);
  return (
    <FormShell
      submitLabel={remove ? "Detach licence" : "Attach licence"}
      busy={busy}
      error={error}
      done={done}
      onSubmit={(event) => {
        event.preventDefault();
        void post("material-license", { materialId: Number(materialId), licenseId: Number(licenseId), remove });
      }}
    >
      <div className="grid grid-cols-3 gap-2">
        <input type="number" min="1" value={materialId} onChange={(e) => setMaterialId(e.target.value)} placeholder="Material ID" className={inputClass} required aria-label="Material ID" />
        <select value={licenseId} onChange={(e) => setLicenseId(e.target.value)} className={inputClass} required aria-label="Licence">
          <option value="">Licence…</option>
          {licenses.map((license) => (
            <option key={license.id} value={license.id}>
              {license.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-xs text-slate-400">
          <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} /> Detach instead
        </label>
      </div>
    </FormShell>
  );
}

/* ------------------------------------------------------------------- roles */

export function RoleSelect({
  profileId,
  role,
  viewerIsOwner,
}: {
  profileId: number;
  role: string;
  viewerIsOwner: boolean;
}) {
  const { post, busy, error } = usePost();
  if (role === "owner") {
    return <span className="rounded-lg bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 ring-1 ring-amber-400/25">{roleLabel(role)}</span>;
  }
  if (!viewerIsOwner) {
    return <span className="text-xs capitalize text-slate-400">{roleLabel(role)}</span>;
  }
  return (
    <span className="inline-flex items-center gap-2">
      <select
        defaultValue={role}
        disabled={busy}
        onChange={(event) => {
          if (window.confirm(`Change this account's role to ${event.target.value}?`)) {
            void post("role", { profileId, role: event.target.value });
          }
        }}
        className="rounded-lg border border-white/15 bg-canvas/80 px-2 py-1 text-[11px] text-white outline-none disabled:opacity-50"
        aria-label="Account role"
      >
        <option value="student">Student</option>
        <option value="moderator">Moderator</option>
        <option value="admin">Admin</option>
      </select>
      {busy ? <Loader2 className="h-3 w-3 animate-spin text-slate-400" /> : null}
      {error ? <span className="text-[11px] text-rose-300">{error}</span> : null}
    </span>
  );
}

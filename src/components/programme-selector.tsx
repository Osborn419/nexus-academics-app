"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { GraduationCap, Loader2, Pencil } from "lucide-react";

interface ProgrammeOption {
  id: number;
  name: string;
  levels: { rank: number; label: string }[];
}

/**
 * Lets a student declare their academic identity: programme, level and entry
 * year. The server pins the active curriculum version for the chosen
 * programme, so requirements stay stable for the student.
 */
export function ProgrammeSelector({
  programmes,
  current,
}: {
  programmes: ProgrammeOption[];
  current: {
    programmeId: number | null;
    programmeName: string | null;
    levelRank: number | null;
    entryYear: string | null;
  };
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(current.programmeId === null);
  const [programmeId, setProgrammeId] = useState<string>(
    current.programmeId ? String(current.programmeId) : "",
  );
  const [levelRank, setLevelRank] = useState<string>(
    current.levelRank ? String(current.levelRank) : "",
  );
  const [entryYear, setEntryYear] = useState(current.entryYear ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const selected = programmes.find((programme) => String(programme.id) === programmeId);

  const save = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/me?action=academic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          programmeId: Number(programmeId),
          levelRank: Number(levelRank),
          entryYear: entryYear.trim() || null,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not save your programme.");
      setEditing(false);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your programme.");
    } finally {
      setLoading(false);
    }
  };

  if (!editing && current.programmeId) {
    const programme = programmes.find((item) => item.id === current.programmeId);
    const levelLabel =
      programme?.levels.find((level) => level.rank === current.levelRank)?.label ??
      (current.levelRank ? `Year ${current.levelRank}` : "");
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-400/10 ring-1 ring-emerald-400/25">
            <GraduationCap className="h-5 w-5 text-emerald-300" />
          </span>
          <div>
            <p className="font-semibold text-slate-100">{current.programmeName}</p>
            <p className="text-xs text-slate-500">
              {levelLabel}
              {current.entryYear ? ` · entered ${current.entryYear}` : ""}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 ring-1 ring-white/10 transition hover:bg-white/10"
        >
          <Pencil className="h-3.5 w-3.5" /> Change
        </button>
      </div>
    );
  }

  const inputClass =
    "w-full rounded-xl border border-white/12 bg-canvas/70 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/20";

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
      <p className="text-sm font-semibold text-white">Choose your programme</p>
      <p className="mt-1 text-xs text-slate-500">
        Pick your degree programme and level so Nexus can show the courses,
        offerings and materials that matter to you.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <select
          value={programmeId}
          onChange={(event) => {
            setProgrammeId(event.target.value);
            setLevelRank("");
          }}
          className={inputClass}
          aria-label="Programme"
        >
          <option value="">Programme…</option>
          {programmes.map((programme) => (
            <option key={programme.id} value={programme.id}>
              {programme.name}
            </option>
          ))}
        </select>
        <select
          value={levelRank}
          onChange={(event) => setLevelRank(event.target.value)}
          className={inputClass}
          aria-label="Level"
          disabled={!selected}
        >
          <option value="">Level…</option>
          {(selected?.levels ?? []).map((level) => (
            <option key={level.rank} value={level.rank}>
              {level.label}
            </option>
          ))}
        </select>
        <input
          value={entryYear}
          onChange={(event) => setEntryYear(event.target.value)}
          placeholder="Entry year (e.g. 2026/2027)"
          className={inputClass}
          aria-label="Entry year"
        />
      </div>
      {error ? <p className="mt-3 text-xs text-rose-300">{error}</p> : null}
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={loading || !programmeId || !levelRank}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 px-4 py-2.5 text-sm font-semibold text-canvas transition hover:brightness-110 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GraduationCap className="h-4 w-4" />}
          Save programme
        </button>
        {current.programmeId ? (
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="text-xs font-medium text-slate-400 hover:text-slate-200"
          >
            Cancel
          </button>
        ) : null}
      </div>
    </div>
  );
}

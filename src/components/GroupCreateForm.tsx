"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/lib/ui";

interface Option {
  id: number;
  name: string;
  level: string;
}

/** Starts a study group in one of the fields this person follows. */
export function GroupCreateForm({ interests, levels, defaultName }: { interests: Option[]; levels: { value: string; label: string }[]; defaultName: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [interestId, setInterestId] = useState(interests[0]?.id ?? 0);
  const [level, setLevel] = useState(interests[0]?.level ?? "some_background");
  const [memberName, setMemberName] = useState(defaultName);
  const [syllabi, setSyllabi] = useState<{ id: number; name: string }[]>([]);
  const [syllabusId, setSyllabusId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The syllabi this person has pasted for the chosen field, any of which can be shared with the group.
  useEffect(() => {
    setSyllabusId("");
    if (!interestId) return;
    fetch(`/api/syllabi?interestId=${interestId}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setSyllabi(Array.isArray(list) ? list.map((s: any) => ({ id: s.id, name: s.name })) : []))
      .catch(() => setSyllabi([]));
  }, [interestId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await postJson<{ code: string }>("/api/groups", { name, interestId, level, memberName, syllabusId: syllabusId || null });
    if (res.ok && res.data) router.push(`/g/${res.data.code}`);
    else {
      setError(res.error);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="g-name" className="label">Group name</label>
        <input id="g-name" className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. PSYC301 study group" required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="g-field" className="label">Field</label>
          <select
            id="g-field"
            className="field"
            value={interestId}
            onChange={(e) => {
              const id = Number(e.target.value);
              setInterestId(id);
              setLevel(interests.find((i) => i.id === id)?.level ?? level);
            }}
          >
            {interests.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="g-level" className="label">Level</label>
          <select id="g-level" className="field" value={level} onChange={(e) => setLevel(e.target.value)}>
            {levels.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="g-syllabus" className="label">Course syllabus (optional)</label>
        <select id="g-syllabus" className="field" value={syllabusId} onChange={(e) => setSyllabusId(e.target.value)} disabled={syllabi.length === 0}>
          <option value="">{syllabi.length === 0 ? "None pasted for this field yet" : "Don't share one"}</option>
          {syllabi.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-sm text-neuron-muted">Members get the same “not on your syllabus” notes on entries. Paste syllabi in Settings.</p>
      </div>
      <div>
        <label htmlFor="g-me" className="label">Your name in the group</label>
        <input id="g-me" className="field" value={memberName} onChange={(e) => setMemberName(e.target.value)} maxLength={30} required />
      </div>
      {error && <p className="error-text">{error}</p>}
      <button type="submit" className="btn-primary" disabled={busy || !name.trim() || !memberName.trim()}>
        {busy ? "Starting…" : "Start the group"}
      </button>
    </form>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/lib/ui";
import { shareLink } from "@/lib/native";

/** The join form on an invite. */
export function GroupJoin({ code, defaultName }: { code: string; defaultName: string }) {
  const router = useRouter();
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="mt-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const res = await postJson(`/api/groups/${encodeURIComponent(code)}`, { action: "join", memberName: name });
        if (res.ok) router.refresh();
        else {
          setError(res.error);
          setBusy(false);
        }
      }}
    >
      <label htmlFor="join-name" className="label">Your name in the group</label>
      <input id="join-name" className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} required />
      {error && <p className="error-text mt-2">{error}</p>}
      <button type="submit" className="btn-primary mt-4 w-full" disabled={busy || !name.trim()}>
        {busy ? "Joining…" : "Join the group"}
      </button>
      <p className="mt-2 text-xs text-neuron-muted">If you don&apos;t follow this field yet, joining adds it to your feed at the group&apos;s level. You can leave any time.</p>
    </form>
  );
}

export function InviteButton({ code, name }: { code: string; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-primary"
      onClick={async () => {
        const url = `${location.origin}/g/${code}`;
        if (await shareLink({ title: `Join ${name} on Neuron`, text: `Join our study group, ${name}, on Neuron.`, url })) return;
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {}
      }}
    >
      {copied ? "Invite link copied" : "Invite people"}
    </button>
  );
}

/** Leave (or, for the owner, end) the group; or the owner removing one member. */
export function GroupActions({
  code,
  leave = false,
  isOwner = false,
  removeUserId,
  removeName,
}: {
  code: string;
  leave?: boolean;
  isOwner?: boolean;
  removeUserId?: number;
  removeName?: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = leave ? (isOwner ? "End the group" : "Leave the group") : `Remove ${removeName}`;
  const question = leave
    ? isOwner
      ? "This removes the group for everyone, with its quizzes. Members keep their own progress."
      : "You'll stop seeing the group and it will stop seeing your progress."
    : `${removeName} will stop seeing the group, and it will stop seeing their progress.`;

  async function go() {
    setBusy(true);
    setError(null);
    const res = await postJson(`/api/groups/${encodeURIComponent(code)}`, leave ? { action: "leave" } : { action: "remove", userId: removeUserId });
    if (!res.ok) {
      setError(res.error);
      setBusy(false);
      return;
    }
    if (leave) router.push("/groups");
    else router.refresh();
  }

  return (
    <div className={leave ? "" : "mt-3"}>
      {confirming ? (
        <div className="rounded-2xl bg-neuron-surface2 p-3 text-sm">
          <p>{question}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn-secondary !min-h-[40px] !border-neuron-danger !text-neuron-danger" disabled={busy} onClick={go}>
              {label}
            </button>
            <button type="button" className="btn-ghost !min-h-[40px]" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={leave ? "btn-secondary" : "text-xs font-bold text-neuron-muted hover:text-neuron-danger"} onClick={() => setConfirming(true)}>
          {label}
        </button>
      )}
      {error && <p className="error-text mt-2">{error}</p>}
    </div>
  );
}

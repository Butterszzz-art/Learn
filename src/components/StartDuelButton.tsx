"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/lib/ui";

/** Starts a duel from this week's quick checks, then opens it so the starter plays first. */
export function StartDuelButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        className="btn-primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await postJson<{ code: string }>("/api/duels", {});
          if (res.ok && res.data) router.push(`/d/${res.data.code}`);
          else {
            setError(res.error);
            setBusy(false);
          }
        }}
      >
        {busy ? "Setting it up…" : "Challenge a friend"}
      </button>
      {error && <p className="error-text mt-2">{error}</p>}
    </div>
  );
}

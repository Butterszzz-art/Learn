"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { DuelReview, DuelView } from "@/lib/duelRules";
import { versusLine } from "@/lib/duelRules";
import { postJson } from "@/lib/ui";
import { shareLink, tap } from "@/lib/native";
import { Logo } from "./brand/LogoMark";

const LETTERS = ["A", "B", "C", "D"];
const tokenKey = (code: string) => `neuron.duel.${code}`;

function readToken(code: string): string | null {
  try {
    return localStorage.getItem(tokenKey(code));
  } catch {
    return null;
  }
}

/**
 * Play a duel one question at a time, without feedback until the end (so
 * nobody learns the answers mid-round), then see the answers explained and
 * everyone's scores.
 */
export function DuelPlay({ code, initial, signedIn, defaultName }: { code: string; initial: DuelView; signedIn: boolean; defaultName: string | null }) {
  const [view, setView] = useState<DuelView>(initial);
  const [review, setReview] = useState<DuelReview | null>(null);
  const [checking, setChecking] = useState(true);
  const [stage, setStage] = useState<"intro" | "play" | "done">("intro");
  const [name, setName] = useState(defaultName ?? "");
  const [answers, setAnswers] = useState<number[]>([]);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Coming back to a duel already played: show the result, not the questions again.
  useEffect(() => {
    const token = readToken(code);
    fetch(`/api/public/duel/${encodeURIComponent(code)}${token ? `?entry=${encodeURIComponent(token)}` : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j) {
          setView(j);
          if (j.review) {
            setReview(j.review);
            setStage("done");
          }
        }
      })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [code]);

  const qs = view.questions;
  const creator = view.entries.find((e) => e.isCreator) ?? null;

  async function submit(final: number[]) {
    setBusy(true);
    setError(null);
    const res = await postJson<{ entryToken: string; review: DuelReview }>(`/api/public/duel/${encodeURIComponent(code)}`, { name, answers: final });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error);
      return;
    }
    try {
      localStorage.setItem(tokenKey(code), res.data.entryToken);
    } catch {}
    setReview(res.data.review);
    setStage("done");
    // Refresh the scoreboard to include this result.
    fetch(`/api/public/duel/${encodeURIComponent(code)}?entry=${encodeURIComponent(res.data.entryToken)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setView(j))
      .catch(() => {});
  }

  function pick(i: number) {
    tap();
    const next = [...answers.slice(0, at), i];
    setAnswers(next);
    if (at + 1 < qs.length) setAt(at + 1);
    else submit(next);
  }

  async function share() {
    const url = `${location.origin}/d/${code}`;
    const you = view.entries.find((e) => e.isYou);
    const text = you ? `I got ${you.score}/${you.total} on what I learned this week. Can you beat me?` : "Can you beat me on what I learned this week?";
    if (await shareLink({ title: "A Neuron duel", text, url })) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  if (qs.length === 0) {
    return (
      <div className="card mt-10 text-center">
        <p className="font-bold">This duel&apos;s questions are no longer available.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl py-6">
      {stage === "intro" && (
        <section className="card !p-6">
          <p className="eyebrow">{view.groupName ? "Study group" : view.isCreator ? "Your duel" : "A friend challenged you"}</p>
          <h1 className="mt-2 font-display text-3xl font-bold leading-tight">
            {view.groupName ? `${view.groupName}: this week's quiz` : view.isCreator ? "Play your own duel first" : `${view.creatorName} challenged you to a duel`}
          </h1>
          <p className="mt-3 text-neuron-muted">
            {view.groupName
              ? `${qs.length} quick questions from what the group has been reading.`
              : `${qs.length} quick questions from what ${view.isCreator ? "you" : view.creatorName} learned this week.`}{" "}
            You&apos;ll see the answers, with explanations, at the end.
          </p>
          {checking ? (
            <p className="mt-5 text-sm text-neuron-muted" role="status">Loading…</p>
          ) : (
            <form
              className="mt-5"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) setStage("play");
              }}
            >
              <label htmlFor="duel-name" className="label">Your name (shown to the others)</label>
              <input id="duel-name" className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoComplete="nickname" required />
              <button type="submit" className="btn-primary mt-4 w-full" disabled={!name.trim()}>
                Start
              </button>
            </form>
          )}
          {view.entries.length > 0 && <Scoreboard view={view} />}
        </section>
      )}

      {stage === "play" && (
        <section className="card !p-6" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-neuron-muted">
            <span>{qs[at].interestName ?? "Quick check"}</span>
            <span>
              {at + 1} of {qs.length}
            </span>
          </div>
          <div className="mt-2 flex gap-1" aria-hidden>
            {qs.map((_, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i < at ? "bg-neuron-accent" : i === at ? "bg-neuron-accent/50" : "bg-neuron-surface2"}`} />
            ))}
          </div>
          <p className="mt-5 text-xl font-bold leading-snug">{qs[at].question}</p>
          <div className="mt-4 grid gap-2.5" role="group" aria-label="Answer options">
            {qs[at].options.map((opt, i) => (
              <button
                key={i}
                type="button"
                disabled={busy}
                onClick={() => pick(i)}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border-2 border-neuron-border bg-neuron-surface2 px-4 py-3 text-left text-[15px] font-semibold leading-snug transition hover:border-neuron-accent/60"
              >
                <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current text-xs font-extrabold opacity-70">
                  {LETTERS[i]}
                </span>
                {opt}
              </button>
            ))}
          </div>
          {busy && <p className="mt-4 text-sm text-neuron-muted" role="status">Checking your answers…</p>}
          {error && (
            <div className="mt-4">
              <p className="error-text">{error}</p>
              <button type="button" className="btn-secondary mt-2" onClick={() => submit(answers)}>
                Try again
              </button>
            </div>
          )}
        </section>
      )}

      {stage === "done" && review && (
        <>
          <section className="card !p-6 text-center">
            <p className="eyebrow">Your result</p>
            <p className="mt-2 font-display text-6xl font-bold">
              {review.score}
              <span className="text-3xl text-neuron-muted">/{review.total}</span>
            </p>
            <p className="mt-2 text-neuron-muted">
              {view.isCreator
                ? "Now send it to a friend and see how they do."
                : view.groupName
                  ? "Everyone in the group plays the same questions this week."
                  : versusLine(review, creator ? { name: creator.name, score: creator.score } : null)}
            </p>
            {view.isCreator && (
              <button type="button" className="btn-primary mt-4" onClick={share}>
                {copied ? "Link copied" : "Send to a friend"}
              </button>
            )}
            <Scoreboard view={view} />
          </section>

          <section className="mt-4 space-y-3" aria-label="Answers">
            {review.items.map((it, n) => (
              <div key={it.cardId} className="card !p-5">
                <p className="text-xs font-bold text-neuron-muted">
                  {n + 1}. {it.correct ? <span className="text-neuron-accent3">Right</span> : <span className="text-neuron-danger">Not quite</span>}
                </p>
                <p className="mt-1 font-bold leading-snug">{it.question}</p>
                <p className="mt-2 text-sm">
                  <span className="font-extrabold text-neuron-accent3">Answer: </span>
                  {it.options[it.correctIndex]}
                </p>
                {!it.correct && it.picked >= 0 && (
                  <p className="mt-1 text-sm text-neuron-muted">You said: {it.options[it.picked]}</p>
                )}
                {it.explanation && <p className="mt-2 text-sm leading-relaxed text-neuron-muted">{it.explanation}</p>}
              </div>
            ))}
          </section>

          {!signedIn && (
            <div className="mt-8 text-center">
              <Logo size={30} className="justify-center" />
              <p className="mt-1 text-neuron-muted">A swipe feed where every card teaches you something real, and helps you remember it.</p>
              <Link href="/signup" className="btn-primary mt-4">
                Start learning — free
              </Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Scoreboard({ view }: { view: DuelView }) {
  if (view.entries.length === 0) return null;
  return (
    <div className="mt-6 border-t border-neuron-border pt-4 text-left">
      <p className="eyebrow mb-2">Who&apos;s played</p>
      <ol className="space-y-1.5">
        {view.entries.map((e) => (
          <li key={e.id} className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 ${e.isYou ? "bg-neuron-accent/15" : "bg-neuron-surface2"}`}>
            <span className="min-w-0 truncate font-semibold">
              {e.name}
              {e.isCreator && <span className="ml-1.5 text-xs font-bold text-neuron-muted">started it</span>}
              {e.isYou && !e.isCreator && <span className="ml-1.5 text-xs font-bold text-neuron-muted">you</span>}
            </span>
            <span className="shrink-0 font-extrabold">
              {e.score}/{e.total}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

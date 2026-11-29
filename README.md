# Neuron

A swipe feed for science and ideas. Same thumb motion as any other feed, except every card teaches one real thing — and the app keeps track of what you actually remember.

- **Feed** — one card per screen: short "bites" drawn from long-form explainers, research summaries with their source and evidence type, diagrams, myth-vs-fact, quick-check questions, and the strongest counterargument to contested claims. It adapts to what you finish, save and skip.
- **Play along** — put-it-in-order cards (tap the steps of a process in sequence), match-it-up cards (pair each idea in an entry with its meaning), guess-the-number cards with a slider, question-first bites you answer in your head before tapping, and counterargument cards where you pick a side first. Once enough people have answered, you see how other readers guessed and voted. Quiz and guess-the-number cards share as a challenge a friend can answer without an account.
- **Listen mode** — reads each card aloud with pauses to think, then moves on by itself. Uses the device's built-in speech, so it costs nothing to run. It picks the most natural-sounding voice the device has (skipping novelty and robotic ones), reads abbreviations and units properly, and has a voice picker and speed setting in Settings, saved per device.
- **Friend duels** — from "Your week", start a duel of five quick checks from what you read. You play first, then send the link; friends play without an account, answers are checked on the server, and everyone sees each answer explained and the scores side by side.
- **Study groups** — follow one field at one level with a class or reading group. Members see each other's progress in that field (and nothing else), play a shared quiz each week, and can share the owner's course syllabus so everyone gets the "not on your syllabus" notes. Invite links work for people without an account: they sign up and land back on the group.
- **A daily set** — five cards a day by default, with a finish card, then the open feed for anyone who wants more. A weekly recap ("Your week") shows ideas met, the deepest rabbit hole and quiz results.
- **Summary length** — every card can be read Brief (two sentences), Standard (a full paragraph) or In-depth (a few paragraphs), switchable on the card itself; the default is set in Settings. Older cards get their in-depth version written the first time anyone asks for it, then it is stored for everyone.
- **Depth on demand** — every bite opens the full, sourced explainer behind it. From there: self-check questions, explain-it-back with feedback, follow-up topics, and "ask about this".
- **Levels** — each field is followed at one of four levels, from first principles to research frontier, and is a sequence that builds on itself.
- **Your path** — each field's sequence is shown in parts of ten entries, on the cards themselves and on the Path page. An entry is finished once you've read every bite in it; finishing a part brings up a completion card with what it added up to and what comes next.
- **How we know this** — every card carries a label (e.g. "4 sources · checked", "Preprint") that opens where it came from: the sources, the source check's score and any claims it couldn't confirm, the evidence type of a research item, caveats for that kind of card, and open reader reports.
- **Memory** — quiz answers and recall checks feed a spaced-repetition schedule (FSRS). Reviews are woven into the feed and collected on the Review tab.
- **Knowledge map and score** — every idea in your fields, shaded by how well you've retained it.
- **Library** — upload a PDF/EPUB or paste an article link for private chapter-by-chapter notes, released into your feed at a pace you set.
- **Research Agent** — ask a question and it searches OpenAlex and Semantic Scholar for real papers before answering (optional, via OpenRouter).
- **Citations** — export any research item, a deep dive's sources, a Library book, or everything you were shown this week as BibTeX or RIS.
- **Course syllabi** — attach a syllabus to a field and entries tell you when a topic isn't on it, or covers newer work than your assigned reading.
- **Learns your taste from reading** — ranking uses how long you spent on a card relative to its length, whether you scrolled back to it, and which entries and ideas you responded to. New readers see more from other fields until it has enough to go on.
- **Retention numbers** — the admin page shows next-day, week-2 and month-2 retention, typical session length, and how each card kind is landing.
- **Stays out of your way** — if you keep skipping one kind of card in a field, the feed stops showing it there, tells you, and lets you bring it back.
- **Installable** — works as a home-screen app with offline reading of loaded cards and an optional once-a-day reminder.

---

## How it works

```
 curated feeds ─┐                    ┌─ bites, quiz, diagram, myth, insight
 web search ────┼─► deep dive ─► source check ─► expand ─┤
 (per interest  │   (once per          │                 └─ concepts + prerequisites
  and level)    │    topic)         held back if                    │
                └────────────────── unsupported                     ▼
                                                            shared card pool
                                                                    │
            per person: interests, levels, what they've seen, ──► ranked feed
            quiz answers, review schedule
```

The key design decision is that **content is shared and state is personal**. A deep dive is researched and written once for an (interest, level) pair and served to everyone at that level; only the ranking, the seen/answered state and the review schedule are per person. Cost therefore grows with the number of topics covered, not the number of users.

| Area | Where |
|---|---|
| Accounts, sessions, account deletion | `src/lib/auth.ts`, `src/middleware.ts` |
| All Claude calls: model tiers, cost logging | `src/lib/ai.ts` |
| Content engine: series, expansion, source check, news, queue, scheduler | `src/lib/engine/` |
| Feed assembly and event recording | `src/lib/feed.ts` |
| Ranking (pure, unit-tested) | `src/lib/rank.ts` |
| Spaced repetition, mastery, knowledge map | `src/lib/learning.ts` |
| Plan limits | `src/lib/plan.ts` |
| Batch writing | `src/lib/batch.ts`, `src/lib/engine/batchSeries.ts` |
| Engagement-based muting | `src/lib/mutes.ts` |
| Citations, syllabi, Research Agent | `src/lib/citations.ts`, `src/lib/syllabus.ts`, `src/lib/researchAgent.ts` |
| Summary provider and upgrades | `src/lib/summaryLlm.ts`, `src/lib/summaryUpgrade.ts` |
| Schema and migrations | `src/db/schema.ts`, `src/db/migrate.ts`, `src/db/migrateV2.ts` |
| Feed UI and card layouts | `src/components/feed/` |

**Models.** Three tiers, set in `src/lib/ai.ts` and overridable by environment variable: a fast model for summaries, bite splitting, quizzes, feedback and Q&A; a main model for deep dives and web-searched roundups; a deep model for research-level entries. Every call's token usage and estimated cost is written to `ai_usage` and shown on the admin page, including cost per active user per day.

**Paid and free models.** With both `ANTHROPIC_API_KEY` and `OPENROUTER_API_KEY` set, each call is routed in `routeForCurrentCall` (`src/lib/ai.ts`). Everything that lands in the shared pool (series, on-demand deep dives, expansions, news) runs on paid Claude with web search, because every reader sees it. A person's own requests (asking about a card, explain-it-back feedback, Library processing, syllabus parsing, topic suggestions) run on Claude for Pro and admin accounts, and on free OpenRouter models for free accounts. With only the OpenRouter key, everything runs on free models, without web search or batching.

**Plans.** Limits live in `src/lib/plan.ts`. Free accounts get 1 on-demand deep dive, 3 questions and 2 explain-backs a day, no custom fields (each would make the paid model write a series for one reader), 1 Library book and 1 syllabus. Pro raises all of these. Each account's paid spend is also capped per day and per month (Pro: $2 a day, $6 a month), so set Pro's price above $6 a month to stay profitable even for the heaviest user.

**Generation runs in the background.** A scheduler decides what the pool is short of (it keeps a few entries ahead of the furthest reader in each series, and refreshes news on a timer) and queues jobs; `/api/cron/tick` works through the queue. A person waiting on an on-demand topic nudges the queue themselves, so they aren't stuck until the next tick.

**Half-price writing.** A deep dive is produced in two steps: a fast model researches the topic with web search, then a stronger model writes it up. When nobody is waiting on the entry (the scheduler is just keeping a series ahead), the write-up goes through the Message Batches API at half price and is published on a later tick; set `BATCH_WRITES=0` to write everything live. Requests a person is waiting on are always live.

**News summaries** are 250–320 words in three paragraphs and can run on any OpenAI-compatible provider (`SUMMARY_LLM_*`, Groq's free tier by default) instead of Anthropic. A guard rejects summaries containing numbers that are not in the source. Summarization is time-bounded on serverless hosts: items it doesn't reach are saved with a short fallback and upgraded by a background job (or `npm run resummarize`).

**Quality.** Before an entry is served, its source links are checked and a second model reads it against the fetched source text. Entries that score low are held back for an admin to review. Every card has a report button; a card reported by several readers is hidden until someone looks.

---

## Run it locally

Requires Node 20+.

```bash
npm install
```

```bash
npm run seed:demo
```

```bash
npm run dev:local
```

Open http://localhost:3000, create an account, and pick some interests. The first account becomes the admin (see `/admin`).

- `dev:local` always uses the local SQLite file at `./data/neuro-digest.db`, even if hosted database credentials are in `.env.local`. The schema and the built-in fact / mental-model banks are created automatically on first request.
- `seed:demo` adds two short hand-written entries so there is something to swipe through without an API key.
- To generate real content, copy `.env.example` to `.env.local`, add your `ANTHROPIC_API_KEY` (or just an `OPENROUTER_API_KEY` for free models) yourself, and run `npm run tick` (or use "Run a generation tick now" on the admin page).

| Command | What it does |
|---|---|
| `npm run dev:local` | Dev server on the local database |
| `npm run dev` | Dev server on whatever `.env.local` points at |
| `npm test` | Unit and integration tests (throwaway database, no AI calls) |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production build |
| `npm run tick` | Plan and run background generation from the command line |
| `npm run tick -- --minutes 30` | A longer run, e.g. to fill the pool before launch |
| `npm run seed:demo` | Demo content (local database only) |
| `npm run resummarize` | Upgrade news items still carrying a fallback summary (`-- --dry` to preview) |
| `npm run db:migrate` | Apply schema changes |
| `npm run push:keys` | Generate keys for push notifications |

---

## Deploy

The app is a standard Next.js app with a libSQL (Turso) database.

1. **Database** — create a Turso database and note its URL and an auth token that doesn't expire.
2. **Host** — import the repository into Vercel (framework preset: Next.js, root directory: the repository root).
3. **Environment variables** — set these in the host's dashboard. Enter the values yourself; don't paste secrets into a chat.

   | Variable | Needed | Purpose |
   |---|---|---|
   | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Yes | Database |
   | `ANTHROPIC_API_KEY` | Yes, for paid quality | Claude for the shared pool and Pro accounts, with web search |
   | `ADMIN_EMAIL` | Yes | Which account is the admin. Set it **before** the first deploy, or whoever signs up first becomes admin |
   | `CRON_SECRET` | Yes | Protects the scheduled generation endpoint |
   | `TICK_BUDGET_MS` | Optional | How long a tick may run. Default 45000 fits a 60-second function limit; raise it on a plan with longer functions |
   | `SUMMARY_LLM_API_KEY`, `SUMMARY_LLM_BASE_URL`, `SUMMARY_LLM_MODEL` | Optional | Cheaper provider for news summaries |
   | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Optional | Research Agent (tab hidden without it). Also runs free accounts' personal requests on free models, and all generation when `ANTHROPIC_API_KEY` is empty (no web search or batching then) |
   | `BATCH_WRITES` | Optional | `0` turns off half-price batch writing |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional | Push notifications |
   | `NEXT_PUBLIC_BILLING_URL` | Optional | Checkout link for the upgrade page |

4. **Schema** — tables are created and upgraded automatically on the first request after each deploy. The upgrade is additive: it adds tables and columns and never rewrites existing rows.
5. **Scheduled generation** — `vercel.json` runs `/api/cron/tick` once a day, which is the most the free Vercel tier allows. On a paid tier, change the schedule to hourly (`0 * * * *`) and raise `TICK_BUDGET_MS`. Any external scheduler can call the endpoint too, with `Authorization: Bearer <CRON_SECRET>`.
6. **Fill the pool before inviting people** — run `npm run tick -- --minutes 30` from your machine with the production variables set, a few times, so new readers land on a full feed.

**Upgrading an existing single-user deployment:** the account that signs up with `ADMIN_EMAIL` inherits the previous interests, Library and explain-it-back history. Existing deep dives stay and are expanded into cards by the scheduler over the first few ticks. The old `SITE_PASSWORD` variable is no longer used and can be removed.

Mobile app packaging is covered in [docs/MOBILE.md](docs/MOBILE.md). What is finished and what still needs doing before a public launch is in [docs/LAUNCH_STATUS.md](docs/LAUNCH_STATUS.md).

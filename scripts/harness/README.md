# Content Harness

Turns one canonical piece (a LinkedIn post or an MDX/MD essay from `damonhenry.com`) into an evaluated, platform-native distribution pack across **LinkedIn, X, Instagram, Substack Notes**, and — for validated winners — **YouTube**. Plus a **content radar** that watches select people and feeds for idea triggers.

Design principle (mirrors *Engineering the Modern Agency*): **creative drafting lives in the model; specs, rendering, grounding, and lint gates live in deterministic code.** Nothing reaches your review queue without passing both gates.

```
LinkedIn post (.md in inbox)  ─┐
                               ├─► Stage 1  atom.json (deterministic parser)
MDX/MD essay (essays/, drafts) ┘        │
Context pack (private) ─────────────────┤
        Stage 2  channel transformers (LLM, strict JSON contracts)
        Stage 3  visual renderer (Omarchy templates → Playwright @2x → PNGs + carousel.pdf)
        Stage 4  Gate A linter (hard rules) + Gate B rubric judge (avg ≥ 4.0, min ≥ 3)
                 └─ fail → regenerate with exact failure reasons (max 2 retries)
        Stage 5  review.md (+ eval-report.json, compare.md for --compare)
        Stage 6  metrics.jsonl → top-20% winners → --video YouTube pack + few-shot refresh
```

---

## Quick start

```bash
# 1. Full pack from a published or draft essay (all text channels + visuals)
npm run harness why-most-agency-ai-transformations-stall-at-month-six

# 2. From a raw LinkedIn post dropped in the private inbox
cp my-post.md ~/Labs/damonhenry-drafts/social/inbox/my-post-slug.md
npm run harness my-post-slug

# 3. One channel only (fast iteration)
npm run harness <slug> -- --channel x

# 4. Compare generator models side by side → variants/<model>/ + compare.md
npm run harness <slug> -- --compare vllm,claude,agy --channel x,instagram

# 5. Winner-triggered YouTube pack (needs a winner flag, see below)
npm run harness:metrics winners
npm run harness <slug> -- --channel youtube --video
```

> `npm run` needs `--` before harness flags: `npm run harness <slug> -- --no-render`.

Output lands in `~/Labs/damonhenry-drafts/social/<slug>/`:

| File | What it is |
| :--- | :--- |
| `atom.json` | Stage-1 canonical atom (anchors, contrasts, tables, verified numbers, angles) |
| `linkedin.md` | Primary post + first comment (UTM link) + 2 follow-ups — or original post + contrarian follow-up |
| `x.md` / `x-card.json` / `x-card.png` | Single post (≤260 chars), thread, 1200×675 dark visual card |
| `instagram.md` | Caption (first line ≤125 chars) |
| `slides.json` / `slides/*.png` / `carousel.pdf` | 6–8 slide 4:5 carousel (shared by IG + LinkedIn PDF document) |
| `substack-notes.md` | 2 essayistic Notes |
| `youtube.md` | Walkthrough outline + 2 Shorts scripts (`--video` only) |
| `eval-report.json` | Per-channel gate results (merged across runs) |
| `review.md` | **The one file you read**: gate summary, approvals, paste-ready copy, thumbnails |

## Flags

| Flag | Default | Meaning |
| :--- | :--- | :--- |
| `--channel a,b` | `linkedin,x,instagram,carousel,notes` | Subset of channels (`youtube` only with `--video`) |
| `--theme light\|dark` | `light` | Carousel theme (X card is always dark) |
| `--backend name` | `vllm` | Single generator backend |
| `--compare a,b,c` | — | Build the pack with each backend into `variants/<b>/`, write `compare.md` |
| `--no-render` | off | Skip PNG/PDF rendering |
| `--video` | off | Generate `youtube.md` (winner-flag required) |
| `--force` | off | Override the winner check |

## LLM backends

Any OpenAI-compatible endpoint plus the headless agent CLIs:

| Backend | Config | Notes |
| :--- | :--- | :--- |
| `vllm` (default) | `HARNESS_LLM_BASE_URL` (default `http://localhost:8002/v1`), `HARNESS_LLM_MODEL` (default `qwen3.8-27b`) | Local, fast. Generation runs **thinking off** (`chat_template_kwargs`); the Qwen thinking budget (~4k tokens) otherwise eats the completion budget |
| `claude` | `claude` CLI on PATH (`claude -p --output-format json`) | Paid; good for `--compare` |
| `agy` | `agy` CLI on PATH, signed in (`agy login --no-browser`) | Paid; good for `--compare` |

Enable/disable via `HARNESS_BACKENDS=vllm,claude,agy`. Env overrides: `HARNESS_LLM_API_KEY`, `HARNESS_LLM_TEMPERATURE`, `HARNESS_LLM_MAX_TOKENS`, `HARNESS_LLM_THINKING=on|off`, `HARNESS_CHROME_PATH`.

**Why one model for production, several for comparison:** the gates are model-agnostic but the voice pack and few-shots are tuned per model. A stable default keeps packs reproducible and lets the quarterly few-shot refresh accumulate signal against one generator. `--compare` is the regression/selection tool — every variant still has to pass Gate A + Gate B, so you compare what survived, not raw drafts.

## Privacy boundary

`romanumero.github.io` is public; drafts and performance data are private. The harness engine lives in this repo (`scripts/harness/`), but **all generated output, context, and metrics live in the private drafts repo**:

```
~/Labs/damonhenry-drafts/
├── harness/
│   ├── context/            ← private context pack (seeded from the starter in this repo)
│   │   ├── voice.md                tone, stance, entity rule
│   │   ├── anti-patterns.json      hard-fail banned list (words, emoji, bro-etry, bait)
│   │   ├── claims-bank.json        approved stats/proof (grounding whitelist)
│   │   ├── icp-angles.md           track → ICP → hook-frame table
│   │   ├── few-shots/*.md          gold examples per platform (quarterly refresh)
│   │   └── radar.json              monitored sources
│   ├── radar/                ideas.jsonl, digest.md, seen.json, inbox-linkedin/
│   ├── metrics.jsonl         append-only performance log
│   └── winner-flags.json     top-20% winner flags
└── social/<slug>/            generated packs
```

First run seeds `context/` from the starter in `scripts/harness/context/` — **edit the private copy**, not the repo starter. If `~/Labs/damonhenry-drafts` isn't a git repo yet, the harness warns you once; clone `romanumero/damonhenry-drafts` there (or set `DRAFTS_DIR=/path`) so drafts, packs, and metrics never leak to GitHub Pages.

## The two gates

**Gate A — deterministic linter (hard fail).** Enforced in code on every artifact:

- Fold/length: LinkedIn hook ≤ 210 chars · X single ≤ 260 · X thread posts ≤ 280 · IG caption first line ≤ 125
- Slide density: ≤ 35 words per slide · cover headline ≤ 10 words · ≤ 4 table rows · 6–8 slides · cover first, close last
- Anti-slop: banned phrases/emoji from `anti-patterns.json`, bro-etry detector (> 4 consecutive single-sentence paragraphs), engagement-bait patterns, per-platform hashtag caps (X/Notes 0, LinkedIn ≤ 2, IG ≤ 5)
- Number grounding: every number in any artifact must appear in the source's verified numbers (digits **and** written-out words like "fifty" → 50) or the claims bank
- Link hygiene: no URL in LinkedIn body / X single / thread post 1; every other URL needs `utm_source`, `utm_medium`, `utm_campaign`

**Gate B — LLM rubric judge** (separate call from generation, scored against `voice.md` + the atom):

| Dimension | 1 (fail) | 5 (ship) |
| :--- | :--- | :--- |
| Voice Fidelity | generic ghostwriter / ChatGPT | indistinguishable from Damon's essays |
| ICP Specificity | "business leaders" advice | the ICP recognizes their own Monday morning |
| Platform Native Fit | copy-pasted & shrunk | written natively for the platform |
| Claim Grounding | invented stories/stats/guarantees | 100% faithful to source + approved claims |

Pass: **avg ≥ 4.0 and min ≥ 3**. Failures (Gate A reasons or Gate B notes) are injected verbatim into the next transform attempt — up to 2 retries.

## Signal loop & winner promotion

```bash
# Weekly (5-minute manual export):
npm run harness:metrics add <slug> -- --platform linkedin --format text \
  --impressions 14200 --comments 38 --saves 94 --profile-visits 112 --referrals 64

# Recompute winners:
npm run harness:metrics winners
```

Score = `1×saves + 2×comments + 3×site_referrals` (impressions deliberately excluded). Top 20% of LinkedIn posts (min 4 rows, else minScore 100) get `promoted: true` in `winner-flags.json`, which unlocks `--video`. Quarterly: promote the top 3 real posts per platform into `context/few-shots/`, and regression-test any `voice.md` or prompt change against 5 golden pieces before adopting.

## Content radar

Monitors select people and feeds for **idea triggers** — ToS-safe by design:

- `linkedin-file`: save a profile's "Recent Activity" page from **your own browser session** into `~/Labs/damonhenry-drafts/harness/radar/inbox-linkedin/<handle>.html`; the parser extracts post text from the saved page (no scraping, no auth bypass)
- `rss`: any public feed · `hn`: Hacker News via Algolia (by author or query) · `github`: public events/releases

```bash
npm run harness:radar -- run                    # fetch all enabled sources
npm run harness:radar -- run -- --source hn:agency-ai
npm run harness:radar -- add li:pete linkedin-file "Pete (saved pages)" '{"handle":"pete"}'
npm run harness:radar -- sources                # list on/off
npm run harness:radar -- digest                 # regenerate digest.md
```

New items are deduped, batch-sent to the LLM with `icp-angles.md`, and kept only if they unlock a genuine angle for agency operators. The digest (`harness/radar/digest.md`) lists each kept idea with its angle, target ICP, and why — pair one with a source essay, then run the harness on it.

## Implementation phases (status)

| Phase | Scope | Status |
| :--- | :--- | :--- |
| v0.1 — Text & Eval Core | CLI, parsers → atom, 5 text transformers, Gate A, Gate B, review.md | ✅ |
| v0.2 — Omarchy Visual Renderer | 5+ slide templates on site tokens, Playwright capture, carousel.pdf | ✅ (explainer-component capture needs a running `npm run dev` — use `flow`/`table`/`steps` slides until wired) |
| v0.3 — Winner Loop & Video | metrics.jsonl, winners, `--video` YouTube pack | ✅ |
| v0.4 — Multi-model & Radar | backend abstraction, `--compare`, radar sources + digest | ✅ |

## Known sharp edges

- Session handoffs and local state (packs, winner flags, radar data, test results) live in the private drafts repo: `~/Labs/damonhenry-drafts/harness/HANDOFF.md` — read it first in a new session.

- Qwen thinking mode: if you switch to a thinking-first local model, set `HARNESS_LLM_MAX_TOKENS` ≥ 16384 or keep thinking off — the thinking budget is deducted from the completion budget.
- The judge is a strict editor by design; expect occasional full-pack rework on trickier sources. That's the cost of zero-slop, and it's visible in `review.md`.
- `--compare` multiplies LLM cost/time per backend; run it on selected channels.

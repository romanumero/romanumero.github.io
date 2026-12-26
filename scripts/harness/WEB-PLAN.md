# Content Harness — Web UI Plan (target: v3 scope)

> Status: **planned, approved** (2026-12-26). Phase 0 in progress.
> Access to state: `~/Labs/damonhenry-drafts/harness/HANDOFF.md` (session notes), this file (architecture).

## Stack

| Piece | Choice | Notes |
|---|---|---|
| Server | Hono 5 (stable) on Node 22 via `@hono/node-server@^2.2` | Node 22.23.1 present; Hono runs natively. Note: `@hono/node-server@1.x` pins hono `^4` — Hono 5 needs node-server 2.x |
| UI | React 19 + `@ui-sdk/react` + `@ui-sdk/core` (ui-sdk.dev, Vercel Labs), pinned at `0.1.0-beta.26` | Repo already has React 19.3.0 (ui-sdk needs 19+; also requires `@types/react >= 19.2.10`). It's a behavior library (popups, listbox/combobox, selection, stick-to-bottom, virtualizer, color-scheme, preferences, shortcuts), not a component kit: we compose our own components and use ui-sdk for a11y/keyboard/focus behavior |
| Build | Vite + TypeScript, app-local (does not touch the Astro site) | Separate build; output served by Hono |
| Styling | Tailwind v4 (fresh, app-local) + Omarchy tokens ported from `src/styles/global.css` | Astro site stays custom-CSS; no cross-contamination |
| DB | **No Postgres** (yet) | see below |
| Access | `tailscale serve --bg --set-path /harness http://127.0.0.1:8787` | Tailscale identity is the gate; never bind 0.0.0.0 (public GPU box, vLLM on :8002). Root `/` is already proxied to :8080 (Open WebUI), so the app lives at `https://romanumero-lambda.tail61d873.ts.net/harness`. **Path model:** serve STRIPS the `/harness` prefix upstream, but the browser requests absolute URLs — anything not under `/harness/` hits Open WebUI. So: Vite `base: '/harness/'` + client fetches `/harness/api/…`, and the Hono server mounts the app at **both** `/` (what serve forwards) and `/harness` (direct local access) |
| Process | systemd user service | Survives reboots; auto-restart |

## Why no Postgres (yet)

1. The files in `~/Labs/damonhenry-drafts` are the system of record — `metrics.jsonl` is deliberately append-only, `eval-report.json` merges per pack, radar state is JSONL. Postgres would be a second source of truth requiring sync (divergence risk) for zero current benefit.
2. Load doesn't justify it: one user, a few packs/week, single-digit manually added metrics rows. No joins, transactions, or concurrent writers needed.
3. Ops cost on a GPU box for a dependency that also needs backup (the drafts dir is git-versioned instead).

All fs reads/writes go through a thin `store/` module (typed interfaces in `shared/`) so Postgres is a drop-in later. **Triggers to revisit**: multi-user use, job history queried across months, metrics volume where per-request JSONL parsing hurts. Docker is already on the box; migration path is easy when/if needed.

## Architecture

```
harness-web/                        (public repo — code only, no secrets)
├── shared/                         TS types: Pack, GateReport, Job, Metric, RadarIdea, ContextFile
├── server/                         Hono, TypeScript
│   ├── index.ts                    binds 127.0.0.1:8787, serves / (built web) + /api
│   ├── routes/                     packs, jobs, metrics, radar, inbox, context, health, assets
│   ├── jobs/runner.ts              spawn, per-job log ring buffer, SSE fan-out, cancel
│   └── store/                      typed fs readers/writers for the drafts dir (the Postgres seam)
└── web/                            Vite + React 19 + TS + @ui-sdk/react + Tailwind v4
    └── src/{pages, components, lib(api client, sse), tokens.css}
```

**Two code paths, deliberately:**
- **Reads + fast writes** (metrics add, winner recompute, radar sources, context save): import the harness's existing ESM modules (`metrics.mjs`, `radar/index.mjs`) in-process. They're clean, exported, side-effect-free.
- **Jobs** (pack builds, radar runs): `child_process.spawn('node', ['scripts/harness/cli.mjs', …])` — verified code path verbatim, crash isolation, stdout/stderr as the log stream. Cancel = spawn `detached: true`, kill the process group.
- **Concurrency: global single-job queue** (max 1 running). Not just per-slug — one 27B model on :8002; two concurrent packs would thrash it.
- **Job history**: in-memory table + append-only `jobs.jsonl` in the drafts dir (audit trail across restarts; running jobs don't survive restarts — documented).

## API

```
GET  /api/health            vLLM up? Chrome path OK? fonts/network? queue depth? drafts-dir git status
GET  /api/packs             scan social/*/ → slug, atom meta, per-channel gate results, youtube?, render status
GET  /api/packs/:slug       full pack: review.md, eval-report.json, variants/, asset list
GET  /api/packs/:slug/file?path=…    traversal-guarded asset/file (png, pdf, md, json)
GET  /api/sources           slugs runnable: essays/ + drafts + inbox/*.md (feeds the New Pack picker)
GET  /api/jobs              queue + history (from jobs.jsonl)
GET  /api/jobs/:id/events   SSE: log lines, status transitions
POST /api/jobs              {source, channels[], theme, backend, compare?, video?, force?, noRender?}
POST /api/jobs/:id/cancel
POST /api/metrics           add row            POST /api/metrics/winners
GET  /api/metrics
GET  /api/radar             sources, ideas.jsonl, digest.md
POST /api/radar/run  {source?}                POST /api/radar/sources  (add/toggle)
GET  /api/context           list: voice.md, icp-angles.md, anti-patterns.json, claims-bank.json, few-shots/*
GET  /api/context/:name     content + last git commit for it
PUT  /api/context/:name     save (JSON validated; write temp→rename; auto-commit in drafts repo)
POST /api/context/:name/revert   git checkout -- (safety net)
POST /api/inbox             upload <slug>.md
```

## Frontend — pages

1. **Dashboard** — health strip (vLLM, queue, drafts-git), active job with live log (`createStickToBottom`), recent packs with gate badges, top winners.
2. **Packs** — list with search/filter (slug, status, winner ★); **Pack detail**: gate summary per channel, rendered slide thumbnails (lightbox), X-card, `carousel.pdf`, paste-ready copy per channel with one-click copy, `review.md` rendered, attempt history (which gate failed, judge scores) — the "why did this fail" story is first-class, not buried in JSON.
3. **New Pack** — dialog: combobox source picker (grouped essays/inbox), channel multi-select, theme, backend, compare toggle (backend multi-select appears), video toggle with winner-state awareness (disabled unless promoted; force checkbox), no-render. Submits → Jobs.
4. **Jobs** — queue view, live log tail, cancel, exit status; history below.
5. **Metrics** — table, add-row form (the "5-minute manual export" becomes 30 seconds), winners panel with scores + threshold, recompute button.
6. **Radar** — digest (rendered), ideas list, sources with on/off switches, add-source form (typed per source kind), run button.
7. **Context** (v3) — file list + markdown viewer/editor for `voice.md`/`icp-angles.md`; JSON editor for `anti-patterns.json`/`claims-bank.json` with schema validation and inline errors (rejects bad saves); few-shots list with view/replace; every save shows diff vs last commit; Revert button. Banner: "prompt changes — run regression against 5 golden pieces before trusting new packs".
8. **Compare viewer** (v3) — for `--compare` packs: per-channel side-by-side (vllm | claude | agy) with gate badges + judge scores, `compare.md` summary on top, "Promote this variant" → `--promote <backend>`.

Cross-cutting: dark-first (Omarchy tokens), keyboard shortcuts (ui-sdk `shortcuts`), toasts, mobile-responsive (iPhone 17 is a tailnet client), deep links (`/packs/<slug>`), `createColorScheme` light/dark, `createPreference` for UI settings.

## Harness CLI addition (public repo)

`npm run harness <slug> -- --promote <backend>` — promote a compare variant to the pack root + regenerate `review.md`. Keeps that logic in the engine (which owns `review.mjs`) rather than duplicating file surgery in the web server; the UI spawns it as a job.

## Phases

| Phase | Scope | Est. |
|---|---|---|
| **0. Foundation** | Clone `romanumero/damonhenry-drafts` into `~/Labs/damonhenry-drafts` (union with existing local state, commit, push); scaffold `harness-web/` (tsconfig, Vite, Tailwind, ui-sdk, AGENTS.md note + `npx skills@latest add vercel-labs/ui --skill ui-sdk`); Hono server + static serving; `tailscale serve`; systemd unit; smoke: health page reachable from Mac + iPhone | 1 day |
| **1. Monitor** | `store/` + read APIs; Dashboard, Packs list/detail, Metrics table, Radar digest (read-only), asset serving | 2 days |
| **2. Manage** | job runner (SSE, queue, cancel, jobs.jsonl); New Pack dialog, Jobs page, metrics add/winners, radar run/sources, inbox upload | 1.5–2 days |
| **3. v3 depth** | Compare viewer + `--promote` CLI; Context editors (JSON validation, diff, revert, auto-commit); single-channel retry; search/deep links/polish | 2–3 days |

**~6.5–8 days total.** Frontend is the bulk — ui-sdk means composing components yourself, with correct a11y/keyboard/focus behavior for free.

## Testing

- **vitest**: store (fixtures from the two known packs — essay-1 full pack, essay-2 compare pack), job queue logic, context validation.
- **Playwright smoke**: New Pack → `--channel x` (fastest) → watch SSE to completion → verify `x.md` + gate badge. Also: cancel mid-run, bad-JSON context save rejected, asset traversal attempts 403.
- **Regression tie-in**: the "5 golden pieces" rule gets a UI action once Phase 3 lands.

## Risks

| Risk | Mitigation |
|---|---|
| `@ui-sdk/react` is beta | Keep usage shallow (popup/listbox/stick-to-bottom/color-scheme/preferences); pin version; components are thin wrappers so swapping is cheap |
| Server restart kills running jobs | Documented; jobs.jsonl audit; re-run is one click |
| Render needs network (Google Fonts) + Chrome | `health` surfaces it; pack is still text-usable (existing behavior) |
| Context edit foot-gun (break voice → bad packs) | Auto-commit per save + Revert + regression banner |
| Beta UI SDK + fresh Tailwind v4 in a public repo | App isolated in `harness-web/`; Astro build untouched; `.gitignore` covers `dist/` + `node_modules` |

## Decisions (approved 2026-12-26)

1. No Postgres (files remain system of record; `store/` is the seam).
2. `tailscale serve` as the access path (HTTPS, Tailscale identity).
3. Global single-job queue (one pack at a time).
4. `--promote` CLI flag for variant promotion.
5. Plan lives in this file (`scripts/harness/WEB-PLAN.md`).

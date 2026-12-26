# AGENTS.md

## ui-sdk

Before using ui-sdk in `harness-web/`, follow the ui-sdk skill if it's installed, and read
`harness-web/node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search
`harness-web/node_modules/@ui-sdk/react/docs/core.md` by heading, and read `rendering.md` next to it.

Install was pinned at `@ui-sdk/react@^0.1.0` (beta) — see `scripts/harness/WEB-PLAN.md` for the
risk note.

## Content harness

- Web UI plan: `scripts/harness/WEB-PLAN.md` (read first for any `harness-web/` work).
- Harness engine: `scripts/harness/README.md` + `HANDOFF.md` pointer in it.
- Privacy boundary: `harness-web/` (public repo) holds code only — no drafts, packs, metrics, or
  context data. All private state lives in `~/Labs/damonhenry-drafts` (private git repo).

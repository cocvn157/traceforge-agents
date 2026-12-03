# TraceForge Agents

**Autonomous Multi-Agent Incident Triage & Self-Healing Orchestrator with Chaos Fault Injection and Trace Diff Replay**

- **Live Studio:** https://cocvn157.github.io/traceforge-agents/
- **HD Demo Video (jsDelivr CDN):** https://cdn.jsdelivr.net/gh/cocvn157/traceforge-agents@media/traceforge-demo.mp4
- **Repository:** https://github.com/cocvn157/traceforge-agents
- **License:** MIT (`2026 Luu Quoc Trung (@cocvn157)`)

![TraceForge Agents Precision Observability Studio](./demo/screenshot.png)

## Why TraceForge Agents

Production multi-agent pipelines fail silently when upstream observability APIs return HTTP `429`, tool calls emit malformed JSON, or retry loops exhaust token budgets. TraceForge Agents wraps a 6-agent incident triage pipeline in deterministic guardrails and lets engineers stress-test recovery live:

1. **Interactive Multi-Agent DAG Topology (`SVG`)** — Watch `Planner -> Log Forensics Agent -> Dependency Probe Agent -> Policy Guard -> Patch Verifier -> Postmortem Writer` transition live through `idle -> running -> faulted -> recovered -> verified` with per-node latency and token telemetry.
2. **Chaos Fault Injection Deck** — Inject deterministic failures on demand:
   - `Inject 429 Rate Limit` — Throttles Log Forensics; verifies exponential backoff + jitter recovery.
   - `Inject Corrupt JSON Tool Output` — Delivers a malformed JSON frame to Dependency Probe; verifies Schema Contract Gate coercion and typed field reconstruction.
   - `Inject Unbounded Token Loop` — Triggers a `+4,800` token canary retry burst on Patch Verifier; verifies Policy Guard ceiling enforcement.
   - `Run Clean Full Recovery` — Executes the nominal 6-agent pipeline end-to-end.
3. **Side-by-Side Trace Diff & Runbook Exporter** — Compares an unprotected baseline trace against the Policy-Guarded TraceForge run (`latencySavedMs`, `tokensSaved`, `retriesHandled`, `schemaRepairs`, `budgetBreachesPrevented`) and exports structured JSON telemetry and Markdown incident runbooks.
4. **Zero-Key Deterministic Engine + Optional BYO-LLM Hook** — Runs 100% locally with zero API keys required (`$0`), while supporting an optional OpenAI-compatible HTTP endpoint in the Policy & BYO-LLM modal with automatic deterministic fallback.

## Architecture

```text
shared/
  types.ts          # Strict TypeScript interfaces for DAG nodes, spans, policies, and diffs
  scenarios.ts      # 3 production incident scenarios (INC-4821, INC-4834, INC-4849)
  orchestrator.ts   # Deterministic multi-agent state machine, schema gate, backoff, BYO-LLM hook
  traceDiff.ts      # Baseline vs repaired trace diffing engine
web/
  index.html        # Inline SVG favicon + IBM Plex Sans / Mono
  src/App.tsx       # Precision Observability Studio shell & step-replay loop
  src/components/
    DagTopology.tsx         # Interactive 6-node SVG DAG with live state transitions
    ChaosDeck.tsx           # Chaos fault injection deck & policy summary
    TraceDiffInspector.tsx  # Side-by-side trace diff, live spans, Markdown & JSON exporters
    PolicyModal.tsx         # Token/step ceiling & optional BYO-LLM HTTP configuration
tests/
  orchestrator.test.ts
  traceDiff.test.ts
  scenarios.test.ts
```

## Quick Start (Windows / macOS / Linux)

```bash
npm install
npx tsc --noEmit
npx vitest run
npm run build
npm run dev
```

On Windows PowerShell, use `npm.cmd` and `npx.cmd`:

```powershell
npm.cmd install
npx.cmd tsc --noEmit
npx.cmd vitest run
npm.cmd run build
```

## Verification Summary

- `npx.cmd tsc --noEmit` — exit `0`
- `npx.cmd vitest run` — `47` passed (`3` test files, `0` failed, `0` skipped)
- `npm.cmd run build` — exit `0`
- Headless Chrome QA — `MOBILE_OVERFLOW=False`, `CONSOLE_ERR=0`, `PAGE_ERR=0`, `BROKEN_IMG=0`

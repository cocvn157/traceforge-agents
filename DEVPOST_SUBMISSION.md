# Zyrelyx Global AI Hackathon — Submission Pack

## Project Name
**TraceForge Agents**

## Tagline
Autonomous Multi-Agent Incident Triage & Self-Healing Orchestrator with Chaos Fault Injection and Trace Diff Replay.

## Links
- **Live Demo (GitHub Pages):** https://cocvn157.github.io/traceforge-agents/
- **GitHub Repository:** https://github.com/cocvn157/traceforge-agents
- **HD Demo Video (MP4 via jsDelivr CDN):** https://cdn.jsdelivr.net/gh/cocvn157/traceforge-agents@media/traceforge-demo.mp4

## Track & Rubric Alignment
- **Technical Architecture (35%):** Pure TypeScript deterministic multi-agent state machine (`shared/orchestrator.ts`, `shared/traceDiff.ts`, `shared/scenarios.ts`) implementing a 6-agent DAG (`Planner -> Log Forensics -> Dependency Probe -> Policy Guard -> Patch Verifier -> Postmortem Writer`), strict per-agent JSON schema contract validation & repair, exponential backoff with deterministic jitter on HTTP `429`, tool allowlist & token-budget enforcement, and an optional OpenAI-compatible BYO-LLM HTTP hook with deterministic fallback. Verified by `47` automated Vitest unit and integration tests.
- **Innovation (25%):** Interactive **Chaos Fault Injection & Trace Diff Replay** directly inside the observability studio. Judges can inject `429 Rate Limit`, `Corrupt JSON Tool Output`, or `Unbounded Token Loop` faults and inspect real-time DAG node transitions (`idle -> running -> faulted -> recovered -> verified`) alongside exact latency and token savings against an unprotected baseline.
- **Real-World Utility (25%):** Models three real production incident classes (`INC-4821` Checkout Redis pool exhaustion, `INC-4834` OAuth2 JWKS rotation cache drift, and `INC-4849` Kafka consumer lag & OOMKill) and exports ready-to-paste Markdown incident runbooks and structured JSON trace bundles.
- **Execution & Demo (15%):** Precision Observability Studio built with React 19, TypeScript, Vite, and `IBM Plex Sans` / `IBM Plex Mono`, verified with `CONSOLE_ERR=0`, `PAGE_ERR=0`, `MOBILE_OVERFLOW=False`, and accompanied by a 1280×720 H.264 walkthrough video.

## Inspiration
On-call incident response increasingly relies on autonomous agent workflows, yet brittle tool integrations (`429` throttling, malformed JSON payloads, and runaway retry loops) often make agent pipelines fail harder than the incidents they are meant to triage. TraceForge Agents makes multi-agent self-healing observable, testable, and deterministic.

## What It Does
- Executes a 6-agent triage DAG step-by-step or end-to-end with zero API key cost (`$0` deterministic engine) or via an optional BYO-LLM endpoint.
- Injects realistic chaos faults (`rate_limit_429`, `corrupt_json`, `token_loop`) and proves how Policy Guard, Schema Contract Gate, and exponential backoff recover cleanly.
- Computes a per-agent **Trace Diff** comparing an unprotected baseline against the guarded TraceForge run, quantifying `latencySavedMs` and `tokensSaved`, and exporting JSON traces and Markdown runbooks.

## How We Built It
- **Engine:** Pure TypeScript (`shared/`) with strict compiler checks (`tsc --noEmit`) and 47 Vitest tests.
- **Frontend:** React 19 + TypeScript + Vite (`web/`) in a Precision Observability Studio layout (`#101318` obsidian canvas, `#4C8BF5` cobalt accent, interactive SVG DAG, and side-by-side Trace Diff inspector).
- **Verification:** Automated TypeScript check, Vitest suite, Vite production build, headless Chrome desktop/mobile audit, and FFmpeg H.264 demo capture.

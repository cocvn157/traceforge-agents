import { AGENT_PIPELINE } from './orchestrator';
import type { AgentId, StepDelta, TraceDiffReport, TraceRun } from './types';

function aggregateByAgent(run: TraceRun): Record<AgentId, { latencyMs: number; tokensUsed: number; finalStatus: 'idle' | 'running' | 'faulted' | 'recovered' | 'verified'; note: string }> {
  const result = {} as Record<
    AgentId,
    { latencyMs: number; tokensUsed: number; finalStatus: 'idle' | 'running' | 'faulted' | 'recovered' | 'verified'; note: string }
  >;

  for (const bp of AGENT_PIPELINE) {
    const agentSpans = run.spans.filter((s) => s.agentId === bp.id);
    const latencyMs = agentSpans.reduce((acc, s) => acc + s.latencyMs, 0);
    const tokensUsed = agentSpans.reduce((acc, s) => acc + s.tokensUsed, 0);
    const lastSpan = agentSpans[agentSpans.length - 1];
    const recoverySpan = agentSpans.find((s) => Boolean(s.recoveryStrategy));
    result[bp.id] = {
      latencyMs,
      tokensUsed,
      finalStatus: run.nodeStates[bp.id]?.status ?? lastSpan?.status ?? 'idle',
      note: recoverySpan?.recoveryStrategy ?? lastSpan?.action ?? 'No activity',
    };
  }
  return result;
}

export function diffTraces(baseline: TraceRun, repaired: TraceRun): TraceDiffReport {
  const baseAgg = aggregateByAgent(baseline);
  const repAgg = aggregateByAgent(repaired);

  const stepDeltas: StepDelta[] = AGENT_PIPELINE.map((bp, index) => {
    const b = baseAgg[bp.id];
    const r = repAgg[bp.id];
    const latencyDeltaMs = b.latencyMs - r.latencyMs;
    const tokensDelta = b.tokensUsed - r.tokensUsed;

    return {
      stepIndex: index + 1,
      agentId: bp.id,
      agentName: bp.label,
      baselineStatus: b.finalStatus === 'faulted' ? 'failed' : b.finalStatus,
      repairedStatus: r.finalStatus,
      baselineLatencyMs: b.latencyMs,
      repairedLatencyMs: r.latencyMs,
      latencyDeltaMs,
      baselineTokens: b.tokensUsed,
      repairedTokens: r.tokensUsed,
      tokensDelta,
      faultNote: b.note,
      recoveryNote: r.note,
    };
  });

  const latencySavedMs = baseline.totalLatencyMs - repaired.totalLatencyMs;
  const tokensSaved = baseline.totalTokens - repaired.totalTokens;

  const verdictParts: string[] = [];
  if (repaired.retriesHandled > 0) {
    verdictParts.push(`${repaired.retriesHandled} rate-limit backoff recovery`);
  }
  if (repaired.schemaRepairs > 0) {
    verdictParts.push(`${repaired.schemaRepairs} corrupt JSON schema repair`);
  }
  if (repaired.budgetBreachesPrevented > 0) {
    verdictParts.push(`${repaired.budgetBreachesPrevented} token loop halt`);
  }

  const verdictSummary =
    verdictParts.length > 0
      ? `TraceForge Policy Guard resolved ${verdictParts.join(', ')}, saving ${latencySavedMs} ms and ${tokensSaved} tokens vs unprotected baseline.`
      : `Clean full recovery completed in ${repaired.totalLatencyMs} ms (${latencySavedMs} ms faster and ${tokensSaved} fewer tokens than baseline).`;

  return {
    baselineRunId: baseline.runId,
    repairedRunId: repaired.runId,
    latencySavedMs,
    tokensSaved,
    retriesHandled: repaired.retriesHandled,
    schemaRepairs: repaired.schemaRepairs,
    budgetBreachesPrevented: repaired.budgetBreachesPrevented,
    stepDeltas,
    verdictSummary,
  };
}

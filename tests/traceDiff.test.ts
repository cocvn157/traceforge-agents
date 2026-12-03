import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY_CONFIG,
  createUnprotectedBaselineRun,
  exportRunbookMarkdown,
  runFullTrace,
} from '../shared/orchestrator';
import { diffTraces } from '../shared/traceDiff';
import { SCENARIOS } from '../shared/scenarios';
import type { FaultType } from '../shared/types';

describe('Trace Diff Replay engine', () => {
  const faults: FaultType[] = ['none', 'rate_limit_429', 'corrupt_json', 'token_loop'];

  it('computes positive latency and token savings across all scenarios and fault modes', () => {
    for (const scenario of SCENARIOS) {
      for (const fault of faults) {
        const baseline = createUnprotectedBaselineRun(scenario.id, fault);
        const repaired = runFullTrace(scenario.id, fault, DEFAULT_POLICY_CONFIG);
        const diff = diffTraces(baseline, repaired);

        expect(diff.stepDeltas).toHaveLength(6);
        expect(diff.latencySavedMs).toBeGreaterThan(0);
        expect(diff.tokensSaved).toBeGreaterThan(0);
        expect(diff.verdictSummary).toBeTruthy();
      }
    }
  });

  it('reports exact retry recovery metrics for 429 rate limit fault', () => {
    const baseline = createUnprotectedBaselineRun('checkout-redis-cascade', 'rate_limit_429');
    const repaired = runFullTrace('checkout-redis-cascade', 'rate_limit_429');
    const diff = diffTraces(baseline, repaired);

    expect(diff.retriesHandled).toBe(1);
    const forensicsDelta = diff.stepDeltas.find((d) => d.agentId === 'log-forensics')!;
    expect(forensicsDelta.baselineStatus).toBe('failed');
    expect(forensicsDelta.repairedStatus).toBe('verified');
    expect(forensicsDelta.latencyDeltaMs).toBeGreaterThan(1000);
  });

  it('reports exact schema repair metrics for corrupt JSON fault', () => {
    const baseline = createUnprotectedBaselineRun('auth-jwks-rotation-drift', 'corrupt_json');
    const repaired = runFullTrace('auth-jwks-rotation-drift', 'corrupt_json');
    const diff = diffTraces(baseline, repaired);

    expect(diff.schemaRepairs).toBe(1);
    const depDelta = diff.stepDeltas.find((d) => d.agentId === 'dependency-probe')!;
    expect(depDelta.baselineStatus).toBe('failed');
    expect(depDelta.repairedStatus).toBe('verified');
    expect(depDelta.tokensDelta).toBeGreaterThan(500);
  });

  it('reports exact token loop prevention savings for unbounded token loop fault', () => {
    const baseline = createUnprotectedBaselineRun('kafka-consumer-lag-oom', 'token_loop');
    const repaired = runFullTrace('kafka-consumer-lag-oom', 'token_loop');
    const diff = diffTraces(baseline, repaired);

    expect(diff.budgetBreachesPrevented).toBe(1);
    expect(diff.tokensSaved).toBeGreaterThan(4000);
    const verifierDelta = diff.stepDeltas.find((d) => d.agentId === 'patch-verifier')!;
    expect(verifierDelta.baselineStatus).toBe('failed');
    expect(verifierDelta.repairedStatus).toBe('verified');
  });

  it('includes diff metrics in exported Markdown runbook when diff is supplied', () => {
    const baseline = createUnprotectedBaselineRun('checkout-redis-cascade', 'token_loop');
    const repaired = runFullTrace('checkout-redis-cascade', 'token_loop');
    const diff = diffTraces(baseline, repaired);
    const md = exportRunbookMarkdown(repaired, diff);

    expect(md).toContain('## Trace Diff Summary (Baseline vs Repaired)');
    expect(md).toContain(`Latency Saved:** ${diff.latencySavedMs} ms`);
    expect(md).toContain(`Tokens Saved:** ${diff.tokensSaved}`);
  });
});

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY_CONFIG,
  runFullTrace,
} from '../shared/orchestrator';
import { SCENARIOS } from '../shared/scenarios';
import type { FaultType } from '../shared/types';

describe('End-to-end scenario matrix verification', () => {
  const matrix: Array<[string, FaultType]> = [
    ['checkout-redis-cascade', 'none'],
    ['checkout-redis-cascade', 'rate_limit_429'],
    ['checkout-redis-cascade', 'corrupt_json'],
    ['checkout-redis-cascade', 'token_loop'],
    ['auth-jwks-rotation-drift', 'none'],
    ['auth-jwks-rotation-drift', 'rate_limit_429'],
    ['auth-jwks-rotation-drift', 'corrupt_json'],
    ['auth-jwks-rotation-drift', 'token_loop'],
    ['kafka-consumer-lag-oom', 'none'],
    ['kafka-consumer-lag-oom', 'rate_limit_429'],
    ['kafka-consumer-lag-oom', 'corrupt_json'],
    ['kafka-consumer-lag-oom', 'token_loop'],
  ];

  it.each(matrix)(
    'completes %s under fault=%s within token budget and strict schema gates',
    (scenarioId, faultMode) => {
      const run = runFullTrace(scenarioId, faultMode, DEFAULT_POLICY_CONFIG);
      expect(run.status).toBe('completed');
      expect(run.totalTokens).toBeLessThanOrEqual(DEFAULT_POLICY_CONFIG.maxTokenBudget);
      expect(run.spans.length).toBeGreaterThanOrEqual(12);
      const finalSpan = run.spans[run.spans.length - 1];
      expect(finalSpan.agentId).toBe('postmortem-writer');
      expect(finalSpan.schemaValid).toBe(true);
    }
  );

  it('produces unique runIds across every scenario/fault combination', () => {
    const ids = new Set<string>();
    for (const s of SCENARIOS) {
      for (const f of ['none', 'rate_limit_429', 'corrupt_json', 'token_loop'] as FaultType[]) {
        const run = runFullTrace(s.id, f);
        expect(ids.has(run.runId)).toBe(false);
        ids.add(run.runId);
      }
    }
    expect(ids.size).toBe(12);
  });
});

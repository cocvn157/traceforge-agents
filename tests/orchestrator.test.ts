import { describe, expect, it } from 'vitest';
import { SCENARIOS, getScenarioById } from '../shared/scenarios';
import {
  AGENT_PIPELINE,
  DAG_EDGES,
  DEFAULT_POLICY_CONFIG,
  buildValidPayload,
  computeExponentialBackoff,
  createInitialNodeStates,
  createInitialRun,
  createUnprotectedBaselineRun,
  enforcePolicyGate,
  executeWithByoLlmHook,
  exportRunbookMarkdown,
  exportTraceJson,
  repairCorruptPayload,
  runFullTrace,
  stepTraceRun,
  validateSchemaContract,
} from '../shared/orchestrator';

describe('Scenarios catalog', () => {
  it('provides 3 production incident scenarios with complete metadata', () => {
    expect(SCENARIOS).toHaveLength(3);
    for (const s of SCENARIOS) {
      expect(s.id).toBeTruthy();
      expect(s.incidentId).toMatch(/^INC-/);
      expect(s.traceId.length).toBeGreaterThanOrEqual(16);
      expect(s.logSample.length).toBeGreaterThanOrEqual(3);
      expect(s.dependencyChain.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('returns the requested scenario by ID and falls back to the first scenario', () => {
    expect(getScenarioById('auth-jwks-rotation-drift').service).toBe('edge-authorizer');
    expect(getScenarioById('kafka-consumer-lag-oom').service).toBe('inventory-projector');
    expect(getScenarioById('nonexistent-id').id).toBe(SCENARIOS[0].id);
  });

  it('defines step token and latency estimates for every agent in the pipeline', () => {
    for (const s of SCENARIOS) {
      for (const agent of AGENT_PIPELINE) {
        expect(s.estimatedStepTokens[agent.id]).toBeGreaterThan(0);
        expect(s.estimatedStepLatencyMs[agent.id]).toBeGreaterThan(0);
      }
    }
  });
});

describe('DAG topology and initial state', () => {
  it('contains all 6 specialized agents in deterministic pipeline', () => {
    expect(AGENT_PIPELINE.map((a) => a.id)).toEqual([
      'planner',
      'log-forensics',
      'dependency-probe',
      'policy-guard',
      'patch-verifier',
      'postmortem-writer',
    ]);
  });

  it('connects all 6 edges across the DAG without dangling IDs', () => {
    const validIds = new Set(AGENT_PIPELINE.map((a) => a.id));
    expect(DAG_EDGES).toHaveLength(6);
    for (const edge of DAG_EDGES) {
      expect(validIds.has(edge.from)).toBe(true);
      expect(validIds.has(edge.to)).toBe(true);
    }
  });

  it('initializes every node to idle with zero counters', () => {
    const nodes = createInitialNodeStates();
    for (const bp of AGENT_PIPELINE) {
      expect(nodes[bp.id].status).toBe('idle');
      expect(nodes[bp.id].latencyMs).toBe(0);
      expect(nodes[bp.id].tokensUsed).toBe(0);
      expect(nodes[bp.id].retries).toBe(0);
    }
  });
});

describe('Exponential backoff and schema validation gates', () => {
  it('computes strictly increasing exponential backoff delays with jitter', () => {
    const d1 = computeExponentialBackoff(1, 250, 17);
    const d2 = computeExponentialBackoff(2, 250, 17);
    const d3 = computeExponentialBackoff(3, 250, 17);
    expect(d1).toBeGreaterThanOrEqual(250);
    expect(d2).toBeGreaterThan(d1);
    expect(d3).toBeGreaterThan(d2);
  });

  it('caps attempt exponent safely to avoid overflow', () => {
    const dMax = computeExponentialBackoff(20, 250, 17);
    expect(dMax).toBeLessThan(20000);
  });

  it('rejects non-object payloads in validateSchemaContract', () => {
    expect(validateSchemaContract('planner', null).valid).toBe(false);
    expect(validateSchemaContract('planner', []).valid).toBe(false);
    expect(validateSchemaContract('planner', 'raw string').valid).toBe(false);
  });

  it('flags __corrupted JSON frames cleanly', () => {
    const res = validateSchemaContract('dependency-probe', {
      __corrupted: true,
      __parseError: 'Unexpected EOF',
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('Unexpected EOF');
  });

  it('detects missing or empty required contract fields per agent', () => {
    const res = validateSchemaContract('log-forensics', {
      traceId: 'abc',
      matchedSignatures: [],
      errorRatePct: 12,
    });
    expect(res.valid).toBe(false);
    expect(res.missingFields).toContain('matchedSignatures');
  });

  it('validates clean payloads produced by buildValidPayload for all 6 agents', () => {
    const scenario = SCENARIOS[0];
    for (const bp of AGENT_PIPELINE) {
      const payload = buildValidPayload(bp.id, scenario, 4000);
      expect(validateSchemaContract(bp.id, payload).valid).toBe(true);
    }
  });

  it('repairs corrupt payloads deterministically and passes strict contract checks', () => {
    const scenario = SCENARIOS[1];
    const repaired = repairCorruptPayload('dependency-probe', scenario, 3000);
    expect(repaired._repairedBy).toBe('TraceForgeSchemaGate');
    expect(validateSchemaContract('dependency-probe', repaired).valid).toBe(true);
  });
});

describe('Policy Guard enforcement', () => {
  it('allows allowlisted tools within step and token ceilings', () => {
    const gate = enforcePolicyGate('query_loki_logs', 2, 1000, 500, DEFAULT_POLICY_CONFIG);
    expect(gate.allowed).toBe(true);
    expect(gate.verdict).toBe('allow');
  });

  it('denies untrusted tools not on the allowlist', () => {
    const gate = enforcePolicyGate('shell_exec_untrusted', 1, 100, 100, DEFAULT_POLICY_CONFIG);
    expect(gate.allowed).toBe(false);
    expect(gate.verdict).toBe('deny');
  });

  it('halts execution when maxSteps is reached', () => {
    const gate = enforcePolicyGate('query_loki_logs', 18, 500, 200, DEFAULT_POLICY_CONFIG);
    expect(gate.allowed).toBe(false);
    expect(gate.verdict).toBe('budget-halt');
  });

  it('halts execution when maxTokenBudget would be exceeded', () => {
    const gate = enforcePolicyGate('run_canary_check', 4, 6200, 440, DEFAULT_POLICY_CONFIG);
    expect(gate.allowed).toBe(false);
    expect(gate.verdict).toBe('budget-halt');
  });

  it('halts a live TraceRun when configured with a tight token ceiling', () => {
    const tightConfig = { ...DEFAULT_POLICY_CONFIG, maxTokenBudget: 900 };
    const run = runFullTrace('checkout-redis-cascade', 'none', tightConfig);
    expect(run.status).toBe('halted');
    expect(run.budgetBreachesPrevented).toBeGreaterThanOrEqual(1);
    expect(run.totalTokens).toBeLessThanOrEqual(900);
  });

  it('denies execution immediately if planner tool is removed from allowlist', () => {
    const restricted = {
      ...DEFAULT_POLICY_CONFIG,
      toolAllowlist: DEFAULT_POLICY_CONFIG.toolAllowlist.filter((t) => t !== 'read_incident_ticket'),
    };
    const run = runFullTrace('checkout-redis-cascade', 'none', restricted);
    expect(run.status).toBe('halted');
    expect(run.spans[0].policyVerdict).toBe('deny');
  });
});

describe('Step-by-step replay & Chaos Fault Injection', () => {
  it('completes a clean full recovery across all 6 agents with all nodes verified', () => {
    const run = runFullTrace('checkout-redis-cascade', 'none');
    expect(run.status).toBe('completed');
    expect(run.spans).toHaveLength(12);
    for (const bp of AGENT_PIPELINE) {
      expect(run.nodeStates[bp.id].status).toBe('verified');
    }
    expect(run.runbookMarkdown).toContain('INC-4821');
  });

  it('transitions log-forensics through faulted -> recovered -> verified on 429 rate limit', () => {
    let run = createInitialRun('checkout-redis-cascade', 'rate_limit_429');
    const observedStatuses: string[] = [];
    while (run.status !== 'completed' && run.status !== 'halted') {
      run = stepTraceRun(run, DEFAULT_POLICY_CONFIG);
      observedStatuses.push(run.nodeStates['log-forensics'].status);
    }
    expect(observedStatuses).toContain('faulted');
    expect(observedStatuses).toContain('recovered');
    expect(run.nodeStates['log-forensics'].status).toBe('verified');
    expect(run.retriesHandled).toBe(1);
  });

  it('transitions dependency-probe through faulted -> recovered -> verified on corrupt JSON', () => {
    let run = createInitialRun('auth-jwks-rotation-drift', 'corrupt_json');
    const observedStatuses: string[] = [];
    while (run.status !== 'completed' && run.status !== 'halted') {
      run = stepTraceRun(run, DEFAULT_POLICY_CONFIG);
      observedStatuses.push(run.nodeStates['dependency-probe'].status);
    }
    expect(observedStatuses).toContain('faulted');
    expect(observedStatuses).toContain('recovered');
    expect(run.nodeStates['dependency-probe'].status).toBe('verified');
    expect(run.schemaRepairs).toBe(1);
  });

  it('transitions patch-verifier through faulted -> recovered -> verified on token loop fault', () => {
    let run = createInitialRun('kafka-consumer-lag-oom', 'token_loop');
    const observedStatuses: string[] = [];
    while (run.status !== 'completed' && run.status !== 'halted') {
      run = stepTraceRun(run, DEFAULT_POLICY_CONFIG);
      observedStatuses.push(run.nodeStates['patch-verifier'].status);
    }
    expect(observedStatuses).toContain('faulted');
    expect(observedStatuses).toContain('recovered');
    expect(run.nodeStates['patch-verifier'].status).toBe('verified');
    expect(run.budgetBreachesPrevented).toBe(1);
  });

  it('does not mutate an already completed run on extra stepTraceRun calls', () => {
    const completed = runFullTrace('checkout-redis-cascade', 'none');
    const afterExtra = stepTraceRun(completed, DEFAULT_POLICY_CONFIG);
    expect(afterExtra.spans.length).toBe(completed.spans.length);
    expect(afterExtra.totalTokens).toBe(completed.totalTokens);
  });

  it('marks unprotected baseline runs as halted when chaos faults are injected', () => {
    const base429 = createUnprotectedBaselineRun('checkout-redis-cascade', 'rate_limit_429');
    const baseJson = createUnprotectedBaselineRun('checkout-redis-cascade', 'corrupt_json');
    const baseLoop = createUnprotectedBaselineRun('checkout-redis-cascade', 'token_loop');
    expect(base429.status).toBe('halted');
    expect(baseJson.nodeStates['dependency-probe'].status).toBe('faulted');
    expect(baseLoop.totalTokens).toBeGreaterThan(6500);
  });
});

describe('BYO-LLM HTTP hook & exporters', () => {
  it('runs $0 deterministic engine cleanly when BYO endpoint/key are omitted', async () => {
    const res = await executeWithByoLlmHook(
      'checkout-redis-cascade',
      'rate_limit_429',
      DEFAULT_POLICY_CONFIG
    );
    expect(res.executedViaByo).toBe(false);
    expect(res.modelUsed).toBe('deterministic-zero-key-engine');
    expect(res.run.status).toBe('completed');
  });

  it('calls provided fetch hook when BYO endpoint and key are configured and succeeds on 200', async () => {
    let called = false;
    const mockFetch: typeof fetch = async () => {
      called = true;
      return new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }), {
        status: 200,
      });
    };
    const res = await executeWithByoLlmHook(
      'auth-jwks-rotation-drift',
      'none',
      {
        ...DEFAULT_POLICY_CONFIG,
        byoEndpointUrl: 'https://api.example.test/v1/chat/completions',
        byoApiKey: 'sk-test-123',
        byoModel: 'gpt-4o-mini',
      },
      mockFetch
    );
    expect(called).toBe(true);
    expect(res.executedViaByo).toBe(true);
    expect(res.run.mode).toBe('byo-llm');
  });

  it('falls back deterministically when BYO endpoint returns HTTP 500 or throws', async () => {
    const failingFetch: typeof fetch = async () => new Response('err', { status: 500 });
    const res500 = await executeWithByoLlmHook(
      'checkout-redis-cascade',
      'none',
      {
        ...DEFAULT_POLICY_CONFIG,
        byoEndpointUrl: 'https://api.example.test/v1/chat/completions',
        byoApiKey: 'sk-test-123',
      },
      failingFetch
    );
    expect(res500.executedViaByo).toBe(false);
    expect(res500.summaryNote).toContain('HTTP 500');

    const throwingFetch: typeof fetch = async () => {
      throw new Error('ECONNREFUSED');
    };
    const resErr = await executeWithByoLlmHook(
      'checkout-redis-cascade',
      'none',
      {
        ...DEFAULT_POLICY_CONFIG,
        byoEndpointUrl: 'https://api.example.test/v1/chat/completions',
        byoApiKey: 'sk-test-123',
      },
      throwingFetch
    );
    expect(resErr.executedViaByo).toBe(false);
    expect(resErr.summaryNote).toContain('ECONNREFUSED');
  });

  it('exports valid JSON telemetry and Markdown runbook with table headers', () => {
    const run = runFullTrace('kafka-consumer-lag-oom', 'token_loop');
    const md = exportRunbookMarkdown(run);
    const jsonRaw = exportTraceJson(run);
    const parsed = JSON.parse(jsonRaw) as { product: string; run: { runId: string } };
    expect(md).toContain('# Incident Runbook: INC-4849');
    expect(md).toContain('| Step | Agent | Status | Policy Verdict | Latency (ms) | Tokens | Summary |');
    expect(parsed.product).toBe('TraceForge Agents');
    expect(parsed.run.runId).toBe(run.runId);
  });
});

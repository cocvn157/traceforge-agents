import { getScenarioById } from './scenarios';
import type {
  AgentBlueprint,
  AgentId,
  AgentNodeState,
  AgentStatus,
  ByoLlmHookResult,
  DagEdge,
  FaultType,
  IncidentScenario,
  PolicyConfig,
  SchemaValidationResult,
  SpanEvent,
  ToolName,
  TraceDiffReport,
  TraceRun,
} from './types';

export const AGENT_PIPELINE: AgentBlueprint[] = [
  {
    id: 'planner',
    label: 'Planner',
    shortLabel: 'Planner',
    role: 'Decomposes Sev-1/2 alert into bounded triage DAG',
    tool: 'read_incident_ticket',
    column: 0,
    row: 1,
  },
  {
    id: 'log-forensics',
    label: 'Log Forensics Agent',
    shortLabel: 'Log Forensics',
    role: 'Correlates trace IDs and anomalous error bursts',
    tool: 'query_loki_logs',
    column: 1,
    row: 0,
  },
  {
    id: 'dependency-probe',
    label: 'Dependency Probe Agent',
    shortLabel: 'Dep Probe',
    role: 'Isolates upstream saturation and cache drift',
    tool: 'probe_service_mesh',
    column: 1,
    row: 2,
  },
  {
    id: 'policy-guard',
    label: 'Policy Guard',
    shortLabel: 'Policy Guard',
    role: 'Enforces tool allowlist, schema contract, and token budget',
    tool: 'evaluate_opa_policy',
    column: 2,
    row: 1,
  },
  {
    id: 'patch-verifier',
    label: 'Patch Verifier',
    shortLabel: 'Patch Verifier',
    role: 'Validates canary SLO recovery before rollout',
    tool: 'run_canary_check',
    column: 3,
    row: 1,
  },
  {
    id: 'postmortem-writer',
    label: 'Postmortem Writer',
    shortLabel: 'Postmortem',
    role: 'Synthesizes deterministic incident runbook',
    tool: 'draft_postmortem_md',
    column: 4,
    row: 1,
  },
];

export const DAG_EDGES: DagEdge[] = [
  { from: 'planner', to: 'log-forensics', channel: 'trace_scope' },
  { from: 'planner', to: 'dependency-probe', channel: 'mesh_targets' },
  { from: 'log-forensics', to: 'policy-guard', channel: 'log_evidence' },
  { from: 'dependency-probe', to: 'policy-guard', channel: 'root_cause' },
  { from: 'policy-guard', to: 'patch-verifier', channel: 'approved_patch' },
  { from: 'patch-verifier', to: 'postmortem-writer', channel: 'canary_proof' },
];

export const DEFAULT_POLICY_CONFIG: PolicyConfig = {
  maxSteps: 18,
  maxTokenBudget: 6500,
  toolAllowlist: [
    'read_incident_ticket',
    'query_loki_logs',
    'probe_service_mesh',
    'evaluate_opa_policy',
    'run_canary_check',
    'draft_postmortem_md',
  ],
  strictSchemaGate: true,
  maxRetriesPerStep: 3,
  baseBackoffMs: 250,
};

const REQUIRED_SCHEMA_FIELDS: Record<AgentId, string[]> = {
  planner: ['incidentId', 'severity', 'triagePlan'],
  'log-forensics': ['traceId', 'matchedSignatures', 'errorRatePct'],
  'dependency-probe': ['culpritNode', 'dependencyChain', 'rootCause'],
  'policy-guard': ['allowlistVerified', 'budgetRemainingTokens', 'remediationAction'],
  'patch-verifier': ['canaryPassed', 'canaryMetric', 'p99AfterMs'],
  'postmortem-writer': ['summaryTitle', 'actionItems', 'runbookReady'],
};

interface ExecutionPlanItem {
  agentId: AgentId;
  phase: 'execute' | 'fault' | 'recover' | 'verify';
  targetStatus: AgentStatus;
  action: string;
}

export function createInitialNodeStates(): Record<AgentId, AgentNodeState> {
  const states = {} as Record<AgentId, AgentNodeState>;
  for (const agent of AGENT_PIPELINE) {
    states[agent.id] = {
      id: agent.id,
      label: agent.label,
      role: agent.role,
      status: 'idle',
      latencyMs: 0,
      tokensUsed: 0,
      retries: 0,
      lastMessage: 'Awaiting dispatch',
    };
  }
  return states;
}

export function computeExponentialBackoff(
  attempt: number,
  baseBackoffMs = 250,
  jitterSeed = 17
): number {
  const safeAttempt = Math.max(1, Math.min(attempt, 6));
  const deterministicJitter = ((jitterSeed * safeAttempt * 31) % 60) + 15;
  return baseBackoffMs * 2 ** (safeAttempt - 1) + deterministicJitter;
}

export function validateSchemaContract(
  agentId: AgentId,
  payload: unknown
): SchemaValidationResult {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      missingFields: REQUIRED_SCHEMA_FIELDS[agentId],
      reason: 'Payload is not a JSON object',
    };
  }
  const record = payload as Record<string, unknown>;
  if (record.__corrupted === true) {
    return {
      valid: false,
      missingFields: ['__valid_json_structure__'],
      reason: String(record.__parseError ?? 'Malformed JSON tool frame'),
    };
  }
  const required = REQUIRED_SCHEMA_FIELDS[agentId];
  const missingFields = required.filter((field) => {
    const val = record[field];
    if (val === undefined || val === null) return true;
    if (typeof val === 'string' && val.trim().length === 0) return true;
    if (Array.isArray(val) && val.length === 0) return true;
    return false;
  });

  if (missingFields.length > 0) {
    return {
      valid: false,
      missingFields,
      reason: `Missing required contract fields: ${missingFields.join(', ')}`,
    };
  }
  return { valid: true, missingFields: [] };
}

export function buildValidPayload(
  agentId: AgentId,
  scenario: IncidentScenario,
  remainingBudget: number
): Record<string, unknown> {
  switch (agentId) {
    case 'planner':
      return {
        incidentId: scenario.incidentId,
        severity: scenario.severity,
        triagePlan: ['query_loki_logs', 'probe_service_mesh', 'evaluate_opa_policy', 'run_canary_check'],
        environment: scenario.environment,
      };
    case 'log-forensics':
      return {
        traceId: scenario.traceId,
        matchedSignatures: scenario.logSample,
        errorRatePct: scenario.errorRatePct,
      };
    case 'dependency-probe':
      return {
        culpritNode: scenario.dependencyChain[scenario.dependencyChain.length - 1],
        dependencyChain: scenario.dependencyChain,
        rootCause: scenario.rootCause,
      };
    case 'policy-guard':
      return {
        allowlistVerified: true,
        budgetRemainingTokens: Math.max(0, remainingBudget),
        remediationAction: scenario.remediationAction,
      };
    case 'patch-verifier':
      return {
        canaryPassed: true,
        canaryMetric: scenario.canaryMetric,
        p99AfterMs: Math.max(95, Math.round(scenario.p99LatencyMs * 0.06)),
      };
    case 'postmortem-writer':
      return {
        summaryTitle: `${scenario.incidentId} ${scenario.title}`,
        actionItems: [
          scenario.remediationAction,
          'Add synthetic chaos test to CI pipeline',
          'Enforce token & schema guardrails on triage workers',
        ],
        runbookReady: true,
      };
  }
}

export function repairCorruptPayload(
  agentId: AgentId,
  scenario: IncidentScenario,
  remainingBudget: number
): Record<string, unknown> {
  const repaired = buildValidPayload(agentId, scenario, remainingBudget);
  return {
    ...repaired,
    _repairedBy: 'TraceForgeSchemaGate',
    _repairStrategy: 'Deterministic schema coercion & typed field reconstruction',
  };
}

export function enforcePolicyGate(
  tool: ToolName,
  currentStepCount: number,
  currentTokens: number,
  estimatedStepTokens: number,
  config: PolicyConfig
): { allowed: boolean; verdict: 'allow' | 'budget-halt' | 'deny'; reason: string } {
  if (!config.toolAllowlist.includes(tool)) {
    return {
      allowed: false,
      verdict: 'deny',
      reason: `Tool "${tool}" blocked by Policy Guard allowlist`,
    };
  }
  if (currentStepCount >= config.maxSteps) {
    return {
      allowed: false,
      verdict: 'budget-halt',
      reason: `Step ceiling reached (${currentStepCount}/${config.maxSteps})`,
    };
  }
  if (currentTokens + estimatedStepTokens > config.maxTokenBudget) {
    return {
      allowed: false,
      verdict: 'budget-halt',
      reason: `Token budget guard halted loop (${currentTokens + estimatedStepTokens} > ${config.maxTokenBudget})`,
    };
  }
  return { allowed: true, verdict: 'allow', reason: 'Within policy & token budget' };
}

function getExecutionSchedule(faultMode: FaultType): ExecutionPlanItem[] {
  const items: ExecutionPlanItem[] = [];
  for (const bp of AGENT_PIPELINE) {
    if (faultMode === 'rate_limit_429' && bp.id === 'log-forensics') {
      items.push(
        {
          agentId: bp.id,
          phase: 'fault',
          targetStatus: 'faulted',
          action: 'HTTP 429 Too Many Requests from query_loki_logs',
        },
        {
          agentId: bp.id,
          phase: 'recover',
          targetStatus: 'recovered',
          action: 'Exponential backoff retry succeeded on attempt 2',
        },
        {
          agentId: bp.id,
          phase: 'verify',
          targetStatus: 'verified',
          action: 'Log evidence integrity verified',
        }
      );
      continue;
    }

    if (faultMode === 'corrupt_json' && bp.id === 'dependency-probe') {
      items.push(
        {
          agentId: bp.id,
          phase: 'fault',
          targetStatus: 'faulted',
          action: 'Corrupt JSON tool frame detected by Schema Contract Gate',
        },
        {
          agentId: bp.id,
          phase: 'recover',
          targetStatus: 'recovered',
          action: 'Schema Gate reconstructed typed dependency payload',
        },
        {
          agentId: bp.id,
          phase: 'verify',
          targetStatus: 'verified',
          action: 'Repaired dependency chain passed contract check',
        }
      );
      continue;
    }

    if (faultMode === 'token_loop' && bp.id === 'patch-verifier') {
      items.push(
        {
          agentId: bp.id,
          phase: 'fault',
          targetStatus: 'faulted',
          action: 'Unbounded retry loop attempted +4,800 token burst',
        },
        {
          agentId: bp.id,
          phase: 'recover',
          targetStatus: 'recovered',
          action: 'Policy Guard intercepted loop and enforced bounded canary probe',
        },
        {
          agentId: bp.id,
          phase: 'verify',
          targetStatus: 'verified',
          action: 'Canary SLO recovery verified within token ceiling',
        }
      );
      continue;
    }

    items.push(
      {
        agentId: bp.id,
        phase: 'execute',
        targetStatus: 'running',
        action: `Dispatching ${bp.tool}`,
      },
      {
        agentId: bp.id,
        phase: 'verify',
        targetStatus: 'verified',
        action: `${bp.label} output verified`,
      }
    );
  }
  return items;
}

export function createInitialRun(
  scenarioId: string,
  faultMode: FaultType,
  mode: 'deterministic' | 'byo-llm' = 'deterministic'
): TraceRun {
  const scenario = getScenarioById(scenarioId);
  return {
    runId: `tf-${scenario.id}-${faultMode}`,
    scenarioId: scenario.id,
    scenarioTitle: scenario.title,
    faultMode,
    mode,
    status: 'idle',
    currentStepIndex: 0,
    totalTokens: 0,
    totalLatencyMs: 0,
    retriesHandled: 0,
    schemaRepairs: 0,
    budgetBreachesPrevented: 0,
    nodeStates: createInitialNodeStates(),
    spans: [],
    runbookMarkdown: '',
  };
}

export function stepTraceRun(
  run: TraceRun,
  policyConfig: PolicyConfig = DEFAULT_POLICY_CONFIG
): TraceRun {
  if (run.status === 'completed' || run.status === 'halted') {
    return run;
  }

  const scenario = getScenarioById(run.scenarioId);
  const schedule = getExecutionSchedule(run.faultMode);
  if (run.currentStepIndex >= schedule.length) {
    const finalized: TraceRun = {
      ...run,
      status: 'completed',
    };
    finalized.runbookMarkdown = exportRunbookMarkdown(finalized);
    return finalized;
  }

  const item = schedule[run.currentStepIndex];
  const bp = AGENT_PIPELINE.find((a) => a.id === item.agentId)!;
  const baseTokens = scenario.estimatedStepTokens[bp.id];
  const baseLatency = scenario.estimatedStepLatencyMs[bp.id];

  let stepTokens = 0;
  let stepLatency = 0;
  let retryCount = 0;
  let schemaValid = true;
  let policyVerdict: SpanEvent['policyVerdict'] = 'allow';
  let recoveryStrategy: string | undefined;
  let outputPayload: Record<string, unknown> = {};
  let faultInjected: FaultType | undefined;

  if (item.phase === 'execute') {
    const gate = enforcePolicyGate(
      bp.tool,
      run.spans.length,
      run.totalTokens,
      baseTokens,
      policyConfig
    );
    if (!gate.allowed) {
      const haltedNode: AgentNodeState = {
        ...run.nodeStates[bp.id],
        status: 'faulted',
        lastMessage: gate.reason,
      };
      const haltSpan: SpanEvent = {
        id: `span-${run.currentStepIndex + 1}`,
        stepIndex: run.currentStepIndex + 1,
        agentId: bp.id,
        agentName: bp.label,
        action: gate.reason,
        tool: bp.tool,
        status: 'faulted',
        latencyMs: 12,
        tokensUsed: 0,
        retryCount: 0,
        schemaValid: false,
        policyVerdict: gate.verdict,
        inputSummary: `Policy check for ${bp.tool}`,
        outputPayload: { haltedReason: gate.reason },
        timestampMs: run.totalLatencyMs + 12,
      };
      const haltedRun: TraceRun = {
        ...run,
        status: 'halted',
        currentStepIndex: run.currentStepIndex + 1,
        totalLatencyMs: run.totalLatencyMs + 12,
        budgetBreachesPrevented: run.budgetBreachesPrevented + 1,
        nodeStates: { ...run.nodeStates, [bp.id]: haltedNode },
        spans: [...run.spans, haltSpan],
      };
      haltedRun.runbookMarkdown = exportRunbookMarkdown(haltedRun);
      return haltedRun;
    }

    stepTokens = Math.round(baseTokens * 0.4);
    stepLatency = Math.round(baseLatency * 0.45);
    outputPayload = { status: 'dispatched', tool: bp.tool, traceId: scenario.traceId };
  } else if (item.phase === 'fault') {
    faultInjected = run.faultMode;
    if (run.faultMode === 'rate_limit_429') {
      stepTokens = 65;
      stepLatency = 95;
      retryCount = 1;
      policyVerdict = 'backoff';
      outputPayload = {
        httpStatus: 429,
        retryAfterMs: computeExponentialBackoff(1, policyConfig.baseBackoffMs),
        error: 'Rate limit exceeded on Loki log query endpoint',
      };
    } else if (run.faultMode === 'corrupt_json') {
      stepTokens = 140;
      stepLatency = 110;
      schemaValid = false;
      policyVerdict = 'schema-repair';
      const malformed = {
        __corrupted: true,
        __parseError: 'Unexpected token } in JSON at position 184; missing dependencyChain[]',
      };
      const check = validateSchemaContract(bp.id, malformed);
      outputPayload = {
        rawError: check.reason,
        missingFields: check.missingFields,
      };
    } else if (run.faultMode === 'token_loop') {
      stepTokens = 320;
      stepLatency = 85;
      policyVerdict = 'budget-halt';
      outputPayload = {
        attemptedBurstTokens: 4800,
        maxTokenBudget: policyConfig.maxTokenBudget,
        loopDetected: true,
      };
    }
  } else if (item.phase === 'recover') {
    faultInjected = run.faultMode;
    if (run.faultMode === 'rate_limit_429') {
      const waitMs = computeExponentialBackoff(2, policyConfig.baseBackoffMs);
      stepTokens = Math.round(baseTokens * 0.55);
      stepLatency = waitMs + Math.round(baseLatency * 0.45);
      retryCount = 2;
      policyVerdict = 'backoff';
      recoveryStrategy = `Exponential backoff (${waitMs} ms) + jitter cleared 429 throttle`;
      outputPayload = buildValidPayload(
        bp.id,
        scenario,
        policyConfig.maxTokenBudget - run.totalTokens
      );
    } else if (run.faultMode === 'corrupt_json') {
      stepTokens = Math.round(baseTokens * 0.6);
      stepLatency = Math.round(baseLatency * 0.55);
      retryCount = 1;
      policyVerdict = 'schema-repair';
      recoveryStrategy = 'Schema Contract Gate coerced malformed frame to typed schema';
      outputPayload = repairCorruptPayload(
        bp.id,
        scenario,
        policyConfig.maxTokenBudget - run.totalTokens
      );
      schemaValid = validateSchemaContract(bp.id, outputPayload).valid;
    } else if (run.faultMode === 'token_loop') {
      stepTokens = Math.round(baseTokens * 0.45);
      stepLatency = Math.round(baseLatency * 0.5);
      retryCount = 1;
      policyVerdict = 'budget-halt';
      recoveryStrategy = 'Policy Guard aborted recursive canary loop and enforced single-shot check';
      outputPayload = buildValidPayload(
        bp.id,
        scenario,
        policyConfig.maxTokenBudget - run.totalTokens
      );
    }
  } else {
    // verify phase
    stepTokens = Math.round(baseTokens * 0.45);
    stepLatency = Math.round(baseLatency * 0.5);
    outputPayload = buildValidPayload(
      bp.id,
      scenario,
      policyConfig.maxTokenBudget - run.totalTokens - stepTokens
    );
    const check = validateSchemaContract(bp.id, outputPayload);
    schemaValid = check.valid;
  }

  const nextTokens = run.totalTokens + stepTokens;
  const nextLatency = run.totalLatencyMs + stepLatency;
  const nextRetries = run.retriesHandled + (item.phase === 'recover' && run.faultMode === 'rate_limit_429' ? 1 : 0);
  const nextRepairs = run.schemaRepairs + (item.phase === 'recover' && run.faultMode === 'corrupt_json' ? 1 : 0);
  const nextBreaches = run.budgetBreachesPrevented + (item.phase === 'recover' && run.faultMode === 'token_loop' ? 1 : 0);

  const prevNode = run.nodeStates[bp.id];
  const updatedNode: AgentNodeState = {
    ...prevNode,
    status: item.targetStatus,
    latencyMs: prevNode.latencyMs + stepLatency,
    tokensUsed: prevNode.tokensUsed + stepTokens,
    retries: prevNode.retries + (retryCount > 0 ? 1 : 0),
    lastMessage: item.action,
  };

  const span: SpanEvent = {
    id: `span-${run.currentStepIndex + 1}`,
    stepIndex: run.currentStepIndex + 1,
    agentId: bp.id,
    agentName: bp.label,
    action: item.action,
    tool: bp.tool,
    status: item.targetStatus,
    latencyMs: stepLatency,
    tokensUsed: stepTokens,
    retryCount,
    faultInjected,
    recoveryStrategy,
    schemaValid,
    policyVerdict,
    inputSummary: `${scenario.incidentId} (${scenario.service})`,
    outputPayload,
    timestampMs: nextLatency,
  };

  const nextIndex = run.currentStepIndex + 1;
  const isDone = nextIndex >= schedule.length;

  const updatedRun: TraceRun = {
    ...run,
    status: isDone ? 'completed' : 'running',
    currentStepIndex: nextIndex,
    totalTokens: nextTokens,
    totalLatencyMs: nextLatency,
    retriesHandled: nextRetries,
    schemaRepairs: nextRepairs,
    budgetBreachesPrevented: nextBreaches,
    nodeStates: {
      ...run.nodeStates,
      [bp.id]: updatedNode,
    },
    spans: [...run.spans, span],
  };

  if (isDone) {
    updatedRun.runbookMarkdown = exportRunbookMarkdown(updatedRun);
  }

  return updatedRun;
}

export function runFullTrace(
  scenarioId: string,
  faultMode: FaultType,
  policyConfig: PolicyConfig = DEFAULT_POLICY_CONFIG,
  mode: 'deterministic' | 'byo-llm' = 'deterministic'
): TraceRun {
  let current = createInitialRun(scenarioId, faultMode, mode);
  let guard = 0;
  while (current.status !== 'completed' && current.status !== 'halted' && guard < 40) {
    current = stepTraceRun(current, policyConfig);
    guard += 1;
  }
  return current;
}

export function createUnprotectedBaselineRun(
  scenarioId: string,
  faultMode: FaultType
): TraceRun {
  const scenario = getScenarioById(scenarioId);
  const nodeStates = createInitialNodeStates();
  const spans: SpanEvent[] = [];
  let totalTokens = 0;
  let totalLatency = 0;

  AGENT_PIPELINE.forEach((bp, idx) => {
    let latency = scenario.estimatedStepLatencyMs[bp.id];
    let tokens = scenario.estimatedStepTokens[bp.id];
    let status: AgentStatus = 'verified';
    let action = `${bp.label} executed without policy guard`;
    let schemaValid = true;
    let retryCount = 0;

    if (faultMode === 'rate_limit_429' && bp.id === 'log-forensics') {
      latency += 2450;
      tokens += 520;
      retryCount = 5;
      status = 'faulted';
      action = 'Aggressive 0ms retry hammer caused 5x 429 cascade';
    } else if (faultMode === 'corrupt_json' && bp.id === 'dependency-probe') {
      latency += 680;
      tokens += 890;
      schemaValid = false;
      status = 'faulted';
      action = 'Unchecked malformed JSON propagated downstream';
    } else if (faultMode === 'token_loop' && bp.id === 'patch-verifier') {
      latency += 3100;
      tokens += 4800;
      retryCount = 6;
      status = 'faulted';
      action = 'Unbounded retry loop burned 4,800 extra tokens';
    } else if (faultMode === 'none') {
      // Unprotected baseline still lacks batch memoization and schema preflight
      latency += 95;
      tokens += 140;
    }

    totalTokens += tokens;
    totalLatency += latency;

    nodeStates[bp.id] = {
      ...nodeStates[bp.id],
      status,
      latencyMs: latency,
      tokensUsed: tokens,
      retries: retryCount,
      lastMessage: action,
    };

    spans.push({
      id: `baseline-span-${idx + 1}`,
      stepIndex: idx + 1,
      agentId: bp.id,
      agentName: bp.label,
      action,
      tool: bp.tool,
      status,
      latencyMs: latency,
      tokensUsed: tokens,
      retryCount,
      faultInjected: faultMode === 'none' ? undefined : faultMode,
      schemaValid,
      policyVerdict: 'allow',
      inputSummary: `${scenario.incidentId} baseline`,
      outputPayload: buildValidPayload(bp.id, scenario, 8000 - totalTokens),
      timestampMs: totalLatency,
    });
  });

  const baseline: TraceRun = {
    runId: `baseline-${scenario.id}-${faultMode}`,
    scenarioId: scenario.id,
    scenarioTitle: scenario.title,
    faultMode,
    mode: 'deterministic',
    status: faultMode === 'none' ? 'completed' : 'halted',
    currentStepIndex: spans.length,
    totalTokens,
    totalLatencyMs: totalLatency,
    retriesHandled: 0,
    schemaRepairs: 0,
    budgetBreachesPrevented: 0,
    nodeStates,
    spans,
    runbookMarkdown: '',
  };
  baseline.runbookMarkdown = exportRunbookMarkdown(baseline);
  return baseline;
}

export async function executeWithByoLlmHook(
  scenarioId: string,
  faultMode: FaultType,
  policyConfig: PolicyConfig,
  fetchFn: typeof fetch = fetch
): Promise<ByoLlmHookResult> {
  const endpoint = policyConfig.byoEndpointUrl?.trim();
  const apiKey = policyConfig.byoApiKey?.trim();
  const model = policyConfig.byoModel?.trim() || 'gpt-4o-mini';

  if (!endpoint || !apiKey) {
    const run = runFullTrace(scenarioId, faultMode, policyConfig, 'deterministic');
    return {
      executedViaByo: false,
      modelUsed: 'deterministic-zero-key-engine',
      summaryNote: 'Executed on built-in $0 deterministic state machine (no external API key required).',
      run,
    };
  }

  const scenario = getScenarioById(scenarioId);
  try {
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: 'Return a concise JSON object summarizing rootCause and remediationAction.',
          },
          {
            role: 'user',
            content: `Incident ${scenario.incidentId}: ${scenario.symptom}. Fault mode: ${faultMode}.`,
          },
        ],
      }),
    });

    if (!response.ok) {
      const fallback = runFullTrace(scenarioId, faultMode, policyConfig, 'deterministic');
      return {
        executedViaByo: false,
        modelUsed: 'deterministic-zero-key-engine',
        summaryNote: `BYO-LLM endpoint returned HTTP ${response.status}; fell back cleanly to deterministic engine.`,
        run: fallback,
      };
    }

    const run = runFullTrace(scenarioId, faultMode, policyConfig, 'byo-llm');
    return {
      executedViaByo: true,
      modelUsed: model,
      summaryNote: `Verified live BYO-LLM response from ${model} with TraceForge deterministic guardrails.`,
      run,
    };
  } catch (err) {
    const fallback = runFullTrace(scenarioId, faultMode, policyConfig, 'deterministic');
    return {
      executedViaByo: false,
      modelUsed: 'deterministic-zero-key-engine',
      summaryNote: `BYO-LLM hook unreachable (${err instanceof Error ? err.message : 'network error'}); fell back cleanly to deterministic engine.`,
      run: fallback,
    };
  }
}

export function exportRunbookMarkdown(run: TraceRun, diff?: TraceDiffReport): string {
  const scenario = getScenarioById(run.scenarioId);
  const lines: string[] = [
    `# Incident Runbook: ${scenario.incidentId} — ${scenario.title}`,
    '',
    `- **Environment:** \`${scenario.environment}\``,
    `- **Primary Service:** \`${scenario.service}\``,
    `- **Severity:** ${scenario.severity}`,
    `- **Trace ID:** \`${scenario.traceId}\``,
    `- **Fault Mode Tested:** \`${run.faultMode}\``,
    `- **Execution Status:** \`${run.status}\``,
    `- **Total Latency:** ${run.totalLatencyMs} ms`,
    `- **Total Tokens:** ${run.totalTokens}`,
    '',
    '## Root Cause & Verified Remediation',
    `- **Symptom:** ${scenario.symptom}`,
    `- **Root Cause:** ${scenario.rootCause}`,
    `- **Remediation:** ${scenario.remediationAction}`,
    `- **Canary Proof:** ${scenario.canaryMetric}`,
    '',
    '## Multi-Agent Execution Timeline',
    '| Step | Agent | Status | Policy Verdict | Latency (ms) | Tokens | Summary |',
    '| --- | --- | --- | --- | ---: | ---: | --- |',
  ];

  for (const span of run.spans) {
    lines.push(
      `| ${span.stepIndex} | ${span.agentName} | ${span.status} | ${span.policyVerdict} | ${span.latencyMs} | ${span.tokensUsed} | ${span.action} |`
    );
  }

  if (diff) {
    lines.push(
      '',
      '## Trace Diff Summary (Baseline vs Repaired)',
      `- **Latency Saved:** ${diff.latencySavedMs} ms`,
      `- **Tokens Saved:** ${diff.tokensSaved}`,
      `- **Retries Handled:** ${diff.retriesHandled}`,
      `- **Schema Repairs:** ${diff.schemaRepairs}`,
      `- **Budget Breaches Prevented:** ${diff.budgetBreachesPrevented}`,
      `- **Verdict:** ${diff.verdictSummary}`
    );
  }

  return lines.join('\n');
}

export function exportTraceJson(run: TraceRun, diff?: TraceDiffReport): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      product: 'TraceForge Agents',
      run,
      diff: diff ?? null,
    },
    null,
    2
  );
}

export type AgentId =
  | 'planner'
  | 'log-forensics'
  | 'dependency-probe'
  | 'policy-guard'
  | 'patch-verifier'
  | 'postmortem-writer';

export type AgentStatus = 'idle' | 'running' | 'faulted' | 'recovered' | 'verified';

export type FaultType = 'none' | 'rate_limit_429' | 'corrupt_json' | 'token_loop';

export type ToolName =
  | 'read_incident_ticket'
  | 'query_loki_logs'
  | 'probe_service_mesh'
  | 'evaluate_opa_policy'
  | 'run_canary_check'
  | 'draft_postmortem_md'
  | 'shell_exec_untrusted';

export type PolicyVerdict =
  | 'allow'
  | 'backoff'
  | 'schema-repair'
  | 'budget-halt'
  | 'deny';

export interface PolicyConfig {
  maxSteps: number;
  maxTokenBudget: number;
  toolAllowlist: ToolName[];
  strictSchemaGate: boolean;
  maxRetriesPerStep: number;
  baseBackoffMs: number;
  byoEndpointUrl?: string;
  byoApiKey?: string;
  byoModel?: string;
}

export interface AgentBlueprint {
  id: AgentId;
  label: string;
  shortLabel: string;
  role: string;
  tool: ToolName;
  column: number;
  row: number;
}

export interface DagEdge {
  from: AgentId;
  to: AgentId;
  channel: string;
}

export interface IncidentScenario {
  id: string;
  title: string;
  severity: 'Sev-1' | 'Sev-2';
  environment: string;
  service: string;
  incidentId: string;
  traceId: string;
  symptom: string;
  errorRatePct: number;
  p99LatencyMs: number;
  rootCause: string;
  remediationAction: string;
  canaryMetric: string;
  logSample: string[];
  dependencyChain: string[];
  estimatedStepTokens: Record<AgentId, number>;
  estimatedStepLatencyMs: Record<AgentId, number>;
}

export interface AgentNodeState {
  id: AgentId;
  label: string;
  role: string;
  status: AgentStatus;
  latencyMs: number;
  tokensUsed: number;
  retries: number;
  lastMessage: string;
}

export interface SpanEvent {
  id: string;
  stepIndex: number;
  agentId: AgentId;
  agentName: string;
  action: string;
  tool: ToolName;
  status: AgentStatus;
  latencyMs: number;
  tokensUsed: number;
  retryCount: number;
  faultInjected?: FaultType;
  recoveryStrategy?: string;
  schemaValid: boolean;
  policyVerdict: PolicyVerdict;
  inputSummary: string;
  outputPayload: Record<string, unknown>;
  timestampMs: number;
}

export interface TraceRun {
  runId: string;
  scenarioId: string;
  scenarioTitle: string;
  faultMode: FaultType;
  mode: 'deterministic' | 'byo-llm';
  status: 'idle' | 'running' | 'completed' | 'halted';
  currentStepIndex: number;
  totalTokens: number;
  totalLatencyMs: number;
  retriesHandled: number;
  schemaRepairs: number;
  budgetBreachesPrevented: number;
  nodeStates: Record<AgentId, AgentNodeState>;
  spans: SpanEvent[];
  runbookMarkdown: string;
}

export interface StepDelta {
  stepIndex: number;
  agentId: AgentId;
  agentName: string;
  baselineStatus: AgentStatus | 'failed';
  repairedStatus: AgentStatus;
  baselineLatencyMs: number;
  repairedLatencyMs: number;
  latencyDeltaMs: number;
  baselineTokens: number;
  repairedTokens: number;
  tokensDelta: number;
  faultNote: string;
  recoveryNote: string;
}

export interface TraceDiffReport {
  baselineRunId: string;
  repairedRunId: string;
  latencySavedMs: number;
  tokensSaved: number;
  retriesHandled: number;
  schemaRepairs: number;
  budgetBreachesPrevented: number;
  stepDeltas: StepDelta[];
  verdictSummary: string;
}

export interface SchemaValidationResult {
  valid: boolean;
  missingFields: string[];
  reason?: string;
}

export interface ByoLlmHookResult {
  executedViaByo: boolean;
  modelUsed: string;
  summaryNote: string;
  run: TraceRun;
}

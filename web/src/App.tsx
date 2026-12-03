import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Play, RotateCcw, StepForward } from 'lucide-react';
import { SCENARIOS, getScenarioById } from '@shared/scenarios';
import {
  DEFAULT_POLICY_CONFIG,
  createInitialRun,
  createUnprotectedBaselineRun,
  executeWithByoLlmHook,
  runFullTrace,
  stepTraceRun,
} from '@shared/orchestrator';
import { diffTraces } from '@shared/traceDiff';
import type { AgentId, FaultType, PolicyConfig, TraceRun } from '@shared/types';
import { DagTopology } from './components/DagTopology';
import { ChaosDeck } from './components/ChaosDeck';
import { TraceDiffInspector } from './components/TraceDiffInspector';
import { PolicyModal } from './components/PolicyModal';

export const App: React.FC = () => {
  const [scenarioId, setScenarioId] = useState<string>(SCENARIOS[0].id);
  const [faultMode, setFaultMode] = useState<FaultType>('rate_limit_429');
  const [policyConfig, setPolicyConfig] = useState<PolicyConfig>(DEFAULT_POLICY_CONFIG);
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId>('log-forensics');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [showPolicyModal, setShowPolicyModal] = useState<boolean>(false);
  const [hookStatusNote, setHookStatusNote] = useState<string>(
    'Deterministic $0-key execution engine ready'
  );

  const [repairedRun, setRepairedRun] = useState<TraceRun>(() =>
    runFullTrace(SCENARIOS[0].id, 'rate_limit_429', DEFAULT_POLICY_CONFIG)
  );

  const scenario = useMemo(() => getScenarioById(scenarioId), [scenarioId]);

  const baselineRun = useMemo(
    () => createUnprotectedBaselineRun(scenarioId, faultMode),
    [scenarioId, faultMode]
  );

  const diffReport = useMemo(
    () => diffTraces(baselineRun, repairedRun),
    [baselineRun, repairedRun]
  );

  useEffect(() => {
    if (!isPlaying) return;
    if (repairedRun.status === 'completed' || repairedRun.status === 'halted') {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setRepairedRun((prev) => stepTraceRun(prev, policyConfig));
    }, 340);
    return () => window.clearTimeout(timer);
  }, [isPlaying, repairedRun, policyConfig]);

  const handleScenarioChange = (nextScenarioId: string) => {
    setIsPlaying(false);
    setScenarioId(nextScenarioId);
    setRepairedRun(runFullTrace(nextScenarioId, faultMode, policyConfig));
  };

  const handleSelectAndRunFault = (nextFault: FaultType) => {
    setFaultMode(nextFault);
    if (nextFault === 'rate_limit_429') setSelectedAgentId('log-forensics');
    else if (nextFault === 'corrupt_json') setSelectedAgentId('dependency-probe');
    else if (nextFault === 'token_loop') setSelectedAgentId('patch-verifier');
    else setSelectedAgentId('planner');

    setRepairedRun(createInitialRun(scenarioId, nextFault));
    setIsPlaying(true);
    setHookStatusNote(`Live chaos replay active: ${nextFault}`);
  };

  const handleStep = () => {
    setIsPlaying(false);
    setRepairedRun((prev) => {
      if (prev.status === 'completed' || prev.status === 'halted') {
        return stepTraceRun(createInitialRun(scenarioId, faultMode), policyConfig);
      }
      return stepTraceRun(prev, policyConfig);
    });
  };

  const handleRunFull = async () => {
    setIsPlaying(false);
    const res = await executeWithByoLlmHook(scenarioId, faultMode, policyConfig);
    setRepairedRun(res.run);
    setHookStatusNote(res.summaryNote);
  };

  const handleReset = () => {
    setIsPlaying(false);
    setRepairedRun(createInitialRun(scenarioId, faultMode));
    setHookStatusNote('Trace reset to idle; ready for step replay');
  };

  const selectedNode = repairedRun.nodeStates[selectedAgentId];

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Activity size={18} strokeWidth={1.5} color="#4C8BF5" />
          </div>
          <div>
            <h1 className="brand-title">TraceForge Agents</h1>
            <p className="brand-subtitle">
              Autonomous incident triage &amp; self-healing orchestrator
            </p>
          </div>
        </div>

        <div className="topbar-controls">
          <select
            aria-label="Select production incident scenario"
            className="select-control"
            value={scenarioId}
            onChange={(e) => handleScenarioChange(e.target.value)}
          >
            {SCENARIOS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.incidentId} — {s.title}
              </option>
            ))}
          </select>

          <button type="button" className="btn" onClick={handleReset}>
            <RotateCcw size={16} strokeWidth={1.5} />
            Reset
          </button>

          <button type="button" className="btn" onClick={handleStep}>
            <StepForward size={16} strokeWidth={1.5} />
            Step replay
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleRunFull}
          >
            <Play size={16} strokeWidth={1.5} />
            Run recovery
          </button>
        </div>
      </header>

      <section className="kpi-strip" aria-label="Telemetry summary">
        <div className="kpi-card">
          <span className="kpi-label">Latency saved vs baseline</span>
          <span className="kpi-value mono">{diffReport.latencySavedMs.toLocaleString()} ms</span>
          <span className="kpi-meta mono">
            {repairedRun.totalLatencyMs.toLocaleString()} ms vs {baselineRun.totalLatencyMs.toLocaleString()} ms baseline
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Tokens saved</span>
          <span className="kpi-value mono">
            {diffReport.tokensSaved.toLocaleString()}
          </span>
          <span className="kpi-meta mono">
            {repairedRun.totalTokens.toLocaleString()} / {policyConfig.maxTokenBudget.toLocaleString()} budget
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Self-healing gates triggered</span>
          <span className="kpi-value mono">
            {repairedRun.retriesHandled + repairedRun.schemaRepairs + repairedRun.budgetBreachesPrevented}
          </span>
          <span className="kpi-meta">
            {repairedRun.retriesHandled} backoff · {repairedRun.schemaRepairs} schema · {repairedRun.budgetBreachesPrevented} loop halt
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Run status</span>
          <span className="kpi-value" style={{ textTransform: 'capitalize' }}>
            {repairedRun.status}
          </span>
          <span className="kpi-meta">{hookStatusNote}</span>
        </div>
      </section>

      <div className="main-grid">
        <section className="panel" aria-label="Live multi-agent DAG">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Live multi-agent DAG topology</h2>
              <p className="panel-subtitle">
                Click any node to inspect state transitions, latency, and token telemetry
              </p>
            </div>

            <div className="status-legend">
              <span className="legend-item">
                <span className="status-dot dot-idle" /> idle
              </span>
              <span className="legend-item">
                <span className="status-dot dot-running" /> running
              </span>
              <span className="legend-item">
                <span className="status-dot dot-faulted" /> faulted
              </span>
              <span className="legend-item">
                <span className="status-dot dot-recovered" /> recovered
              </span>
              <span className="legend-item">
                <span className="status-dot dot-verified" /> verified
              </span>
            </div>
          </div>

          <DagTopology
            nodeStates={repairedRun.nodeStates}
            selectedAgentId={selectedAgentId}
            onSelectAgent={setSelectedAgentId}
          />

          <div className="incident-strip">
            <div className="incident-meta-row">
              <span className="keycap">{scenario.incidentId}</span>
              <span className="keycap">{scenario.severity}</span>
              <span className="keycap">{scenario.environment}</span>
              <span>
                Selected node: <strong>{selectedNode.label}</strong> ({selectedNode.status}) —{' '}
                {selectedNode.lastMessage}
              </span>
            </div>
            <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              trace:{scenario.traceId.slice(0, 12)}
            </span>
          </div>
        </section>

        <ChaosDeck
          faultMode={faultMode}
          policyConfig={policyConfig}
          onSelectAndRunFault={handleSelectAndRunFault}
          onOpenPolicyModal={() => setShowPolicyModal(true)}
        />
      </div>

      <TraceDiffInspector
        repairedRun={repairedRun}
        baselineRun={baselineRun}
        diffReport={diffReport}
        selectedAgentId={selectedAgentId}
      />

      {showPolicyModal && (
        <PolicyModal
          config={policyConfig}
          onSave={(next) => {
            setPolicyConfig(next);
            setRepairedRun(runFullTrace(scenarioId, faultMode, next));
            setHookStatusNote(
              next.byoEndpointUrl
                ? 'BYO-LLM hook configured; deterministic fallback armed'
                : 'Policy Guard thresholds updated'
            );
          }}
          onClose={() => setShowPolicyModal(false)}
        />
      )}
    </div>
  );
};

export default App;

import React from 'react';
import { ShieldAlert, Zap, RefreshCw, CheckCircle2 } from 'lucide-react';
import type { FaultType, PolicyConfig } from '@shared/types';

interface ChaosDeckProps {
  faultMode: FaultType;
  policyConfig: PolicyConfig;
  onSelectAndRunFault: (fault: FaultType) => void;
  onOpenPolicyModal: () => void;
}

interface ChaosOption {
  id: FaultType;
  title: string;
  description: string;
  target: string;
  icon: React.ReactNode;
}

const CHAOS_OPTIONS: ChaosOption[] = [
  {
    id: 'rate_limit_429',
    title: 'Inject 429 Rate Limit',
    description: 'Throttles Log Forensics endpoint; tests exponential backoff + jitter recovery',
    target: 'Log Forensics',
    icon: <RefreshCw size={16} strokeWidth={1.5} />,
  },
  {
    id: 'corrupt_json',
    title: 'Inject Corrupt JSON Tool Output',
    description: 'Delivers malformed JSON frame; tests Schema Contract Gate & typed repair',
    target: 'Dep Probe',
    icon: <ShieldAlert size={16} strokeWidth={1.5} />,
  },
  {
    id: 'token_loop',
    title: 'Inject Unbounded Token Loop',
    description: 'Triggers +4,800 token canary loop; tests Policy Guard ceiling halt',
    target: 'Patch Verifier',
    icon: <Zap size={16} strokeWidth={1.5} />,
  },
  {
    id: 'none',
    title: 'Run Clean Full Recovery',
    description: 'Executes nominal 6-agent pipeline with strict schema and budget gates',
    target: 'All 6 agents',
    icon: <CheckCircle2 size={16} strokeWidth={1.5} />,
  },
];

export const ChaosDeck: React.FC<ChaosDeckProps> = ({
  faultMode,
  policyConfig,
  onSelectAndRunFault,
  onOpenPolicyModal,
}) => {
  return (
    <section className="panel" aria-label="Chaos fault injection deck">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Chaos fault injection deck</h2>
          <p className="panel-subtitle">
            Inject deterministic failures to verify autonomous recovery
          </p>
        </div>
        <button type="button" className="btn" onClick={onOpenPolicyModal}>
          Policy &amp; BYO-LLM
        </button>
      </div>

      <div className="chaos-list">
        {CHAOS_OPTIONS.map((opt) => {
          const isSelected = faultMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              className={`chaos-btn${isSelected ? ' selected' : ''}`}
              onClick={() => onSelectAndRunFault(opt.id)}
              aria-pressed={isSelected}
            >
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                  {opt.icon}
                </span>
                <div>
                  <p className="chaos-btn-title">{opt.title}</p>
                  <p className="chaos-btn-desc">{opt.description}</p>
                </div>
              </div>
              <span className="keycap">{opt.target}</span>
            </button>
          );
        })}
      </div>

      <div className="policy-summary-grid">
        <div className="policy-chip">
          <span className="policy-chip-label">Token ceiling</span>
          <span className="policy-chip-val mono">
            {policyConfig.maxTokenBudget.toLocaleString()} tok
          </span>
        </div>
        <div className="policy-chip">
          <span className="policy-chip-label">Max step budget</span>
          <span className="policy-chip-val mono">{policyConfig.maxSteps} steps</span>
        </div>
        <div className="policy-chip">
          <span className="policy-chip-label">Schema gate</span>
          <span className="policy-chip-val">
            {policyConfig.strictSchemaGate ? 'Strict typed check' : 'Permissive'}
          </span>
        </div>
        <div className="policy-chip">
          <span className="policy-chip-label">Inference mode</span>
          <span className="policy-chip-val">
            {policyConfig.byoEndpointUrl ? 'BYO-LLM HTTP hook' : '$0 Deterministic'}
          </span>
        </div>
      </div>
    </section>
  );
};

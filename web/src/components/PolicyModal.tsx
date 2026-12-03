import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { PolicyConfig } from '@shared/types';

interface PolicyModalProps {
  config: PolicyConfig;
  onSave: (next: PolicyConfig) => void;
  onClose: () => void;
}

export const PolicyModal: React.FC<PolicyModalProps> = ({
  config,
  onSave,
  onClose,
}) => {
  const [maxTokenBudget, setMaxTokenBudget] = useState(config.maxTokenBudget);
  const [maxSteps, setMaxSteps] = useState(config.maxSteps);
  const [baseBackoffMs, setBaseBackoffMs] = useState(config.baseBackoffMs);
  const [byoEndpointUrl, setByoEndpointUrl] = useState(config.byoEndpointUrl ?? '');
  const [byoModel, setByoModel] = useState(config.byoModel ?? 'gpt-4o-mini');
  const [byoApiKey, setByoApiKey] = useState(config.byoApiKey ?? '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...config,
      maxTokenBudget: Math.max(500, Number(maxTokenBudget) || 6500),
      maxSteps: Math.max(4, Number(maxSteps) || 18),
      baseBackoffMs: Math.max(50, Number(baseBackoffMs) || 250),
      byoEndpointUrl: byoEndpointUrl.trim() || undefined,
      byoModel: byoModel.trim() || undefined,
      byoApiKey: byoApiKey.trim() || undefined,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Policy Guard and BYO-LLM configuration">
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Policy Guard &amp; BYO-LLM hook</h2>
            <p className="panel-subtitle">
              Runs on built-in $0 deterministic engine by default; supply an OpenAI-compatible URL to probe live models
            </p>
          </div>
          <button type="button" className="btn" onClick={onClose} aria-label="Close modal">
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="policy-summary-grid">
          <div className="field-group">
            <label className="field-label" htmlFor="max-token-input">
              Max token budget
            </label>
            <input
              id="max-token-input"
              type="number"
              className="text-input mono"
              value={maxTokenBudget}
              onChange={(e) => setMaxTokenBudget(Number(e.target.value))}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="max-steps-input">
              Max execution steps
            </label>
            <input
              id="max-steps-input"
              type="number"
              className="text-input mono"
              value={maxSteps}
              onChange={(e) => setMaxSteps(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="backoff-input">
            Base backoff (ms)
          </label>
          <input
            id="backoff-input"
            type="number"
            className="text-input mono"
            value={baseBackoffMs}
            onChange={(e) => setBaseBackoffMs(Number(e.target.value))}
          />
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="byo-url-input">
            Optional BYO-LLM endpoint URL
          </label>
          <input
            id="byo-url-input"
            type="url"
            placeholder="https://api.openai.com/v1/chat/completions"
            className="text-input mono"
            value={byoEndpointUrl}
            onChange={(e) => setByoEndpointUrl(e.target.value)}
          />
        </div>

        <div className="policy-summary-grid">
          <div className="field-group">
            <label className="field-label" htmlFor="byo-model-input">
              Model name
            </label>
            <input
              id="byo-model-input"
              type="text"
              className="text-input mono"
              value={byoModel}
              onChange={(e) => setByoModel(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="byo-key-input">
              API key (memory only)
            </label>
            <input
              id="byo-key-input"
              type="password"
              placeholder="Optional"
              className="text-input mono"
              value={byoApiKey}
              onChange={(e) => setByoApiKey(e.target.value)}
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Apply policy
          </button>
        </div>
      </form>
    </div>
  );
};

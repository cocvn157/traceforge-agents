import React, { useState } from 'react';
import { Download, Copy, Check } from 'lucide-react';
import { exportRunbookMarkdown, exportTraceJson } from '@shared/orchestrator';
import type { AgentId, AgentStatus, TraceDiffReport, TraceRun } from '@shared/types';

interface TraceDiffInspectorProps {
  repairedRun: TraceRun;
  baselineRun: TraceRun;
  diffReport: TraceDiffReport;
  selectedAgentId: AgentId;
}

type InspectorTab = 'diff' | 'spans' | 'runbook' | 'json';

function badgeClass(status: AgentStatus | 'failed'): string {
  switch (status) {
    case 'verified':
      return 'badge-pill badge-verified';
    case 'recovered':
      return 'badge-pill badge-recovered';
    case 'faulted':
    case 'failed':
      return 'badge-pill badge-faulted';
    case 'running':
      return 'badge-pill badge-running';
    default:
      return 'badge-pill badge-idle';
  }
}

export const TraceDiffInspector: React.FC<TraceDiffInspectorProps> = ({
  repairedRun,
  baselineRun,
  diffReport,
  selectedAgentId,
}) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('diff');
  const [copied, setCopied] = useState(false);

  const markdownText = exportRunbookMarkdown(repairedRun, diffReport);
  const jsonText = exportTraceJson(repairedRun, diffReport);

  const handleDownload = (format: 'json' | 'md') => {
    const content = format === 'json' ? jsonText : markdownText;
    const mime = format === 'json' ? 'application/json' : 'text/markdown';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${repairedRun.runId}.${format === 'json' ? 'trace.json' : 'runbook.md'}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    const text = activeTab === 'json' ? jsonText : markdownText;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="panel" aria-label="Side-by-side trace diff inspector">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Side-by-side trace diff &amp; runbook inspector</h2>
          <p className="panel-subtitle">{diffReport.verdictSummary}</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="tabs-bar" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'diff'}
              className={`tab-btn${activeTab === 'diff' ? ' active' : ''}`}
              onClick={() => setActiveTab('diff')}
            >
              Trace diff
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'spans'}
              className={`tab-btn${activeTab === 'spans' ? ' active' : ''}`}
              onClick={() => setActiveTab('spans')}
            >
              Live spans ({repairedRun.spans.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'runbook'}
              className={`tab-btn${activeTab === 'runbook' ? ' active' : ''}`}
              onClick={() => setActiveTab('runbook')}
            >
              Runbook MD
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'json'}
              className={`tab-btn${activeTab === 'json' ? ' active' : ''}`}
              onClick={() => setActiveTab('json')}
            >
              JSON export
            </button>
          </div>

          <button type="button" className="btn" onClick={() => handleDownload('md')}>
            <Download size={16} strokeWidth={1.5} />
            Export MD
          </button>
          <button type="button" className="btn" onClick={() => handleDownload('json')}>
            <Download size={16} strokeWidth={1.5} />
            Export JSON
          </button>
          {(activeTab === 'runbook' || activeTab === 'json') && (
            <button type="button" className="btn" onClick={handleCopy}>
              {copied ? <Check size={16} strokeWidth={1.5} /> : <Copy size={16} strokeWidth={1.5} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>
      </div>

      {activeTab === 'diff' && (
        <div className="diff-table-wrap">
          <table className="diff-table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>Baseline (unprotected)</th>
                <th>TraceForge (guarded)</th>
                <th className="num-col">Baseline ms</th>
                <th className="num-col">Repaired ms</th>
                <th className="num-col">Tokens saved</th>
                <th>Recovery note</th>
              </tr>
            </thead>
            <tbody>
              {diffReport.stepDeltas.map((delta) => {
                const isSelected = delta.agentId === selectedAgentId;
                return (
                  <tr
                    key={delta.agentId}
                    style={
                      isSelected
                        ? { backgroundColor: 'rgba(76, 139, 245, 0.08)' }
                        : undefined
                    }
                  >
                    <td style={{ fontWeight: 500 }}>{delta.agentName}</td>
                    <td>
                      <span className={badgeClass(delta.baselineStatus)}>
                        {delta.baselineStatus}
                      </span>
                    </td>
                    <td>
                      <span className={badgeClass(delta.repairedStatus)}>
                        {delta.repairedStatus}
                      </span>
                    </td>
                    <td className="num-col mono">{delta.baselineLatencyMs}</td>
                    <td className="num-col mono">{delta.repairedLatencyMs}</td>
                    <td
                      className="num-col mono"
                      style={{
                        color:
                          delta.tokensDelta > 0
                            ? 'var(--status-green)'
                            : 'var(--text-secondary)',
                      }}
                    >
                      {delta.tokensDelta >= 0 ? `+${delta.tokensDelta}` : delta.tokensDelta}
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>{delta.recoveryNote}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'spans' && (
        <div className="diff-table-wrap">
          <table className="diff-table">
            <thead>
              <tr>
                <th>Step</th>
                <th>Agent</th>
                <th>Tool</th>
                <th>Status</th>
                <th>Policy verdict</th>
                <th className="num-col">Latency</th>
                <th className="num-col">Tokens</th>
                <th>Event detail</th>
              </tr>
            </thead>
            <tbody>
              {repairedRun.spans.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ color: 'var(--text-muted)' }}>
                    Press Step replay or Run recovery to stream span telemetry
                  </td>
                </tr>
              ) : (
                repairedRun.spans.map((span) => (
                  <tr key={span.id}>
                    <td className="mono">{`[${String(span.stepIndex).padStart(2, '0')}]`}</td>
                    <td style={{ fontWeight: 500 }}>{span.agentName}</td>
                    <td className="mono" style={{ color: 'var(--text-secondary)' }}>
                      {span.tool}
                    </td>
                    <td>
                      <span className={badgeClass(span.status)}>{span.status}</span>
                    </td>
                    <td className="mono">{span.policyVerdict}</td>
                    <td className="num-col mono">{span.latencyMs} ms</td>
                    <td className="num-col mono">{span.tokensUsed}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>
                      {span.recoveryStrategy ?? span.action}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'runbook' && (
        <pre className="code-preview">{markdownText}</pre>
      )}

      {activeTab === 'json' && (
        <pre className="code-preview">{jsonText}</pre>
      )}

      <div className="footer-bar">
        <span>
          Baseline total: <strong className="mono">{baselineRun.totalLatencyMs} ms</strong> /{' '}
          <strong className="mono">{baselineRun.totalTokens} tok</strong>
        </span>
        <span>
          Repaired total: <strong className="mono">{repairedRun.totalLatencyMs} ms</strong> /{' '}
          <strong className="mono">{repairedRun.totalTokens} tok</strong>
        </span>
      </div>
    </section>
  );
};

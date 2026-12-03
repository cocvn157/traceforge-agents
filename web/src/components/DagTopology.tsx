import React from 'react';
import { AGENT_PIPELINE, DAG_EDGES } from '@shared/orchestrator';
import type { AgentId, AgentNodeState, AgentStatus } from '@shared/types';

interface DagTopologyProps {
  nodeStates: Record<AgentId, AgentNodeState>;
  selectedAgentId: AgentId;
  onSelectAgent: (id: AgentId) => void;
}

const NODE_COORDS: Record<AgentId, { x: number; y: number }> = {
  planner: { x: 16, y: 112 },
  'log-forensics': { x: 244, y: 28 },
  'dependency-probe': { x: 244, y: 196 },
  'policy-guard': { x: 472, y: 112 },
  'patch-verifier': { x: 700, y: 112 },
  'postmortem-writer': { x: 928, y: 112 },
};

const NODE_W = 152;
const NODE_H = 84;

function statusColor(status: AgentStatus): string {
  switch (status) {
    case 'running':
      return '#4C8BF5';
    case 'faulted':
      return '#F85149';
    case 'recovered':
      return '#E59934';
    case 'verified':
      return '#3FB950';
    default:
      return '#6E7686';
  }
}

function statusStroke(status: AgentStatus, selected: boolean): string {
  if (selected) return '#4C8BF5';
  if (status === 'faulted') return 'rgba(248, 81, 73, 0.55)';
  if (status === 'recovered') return 'rgba(229, 153, 52, 0.55)';
  if (status === 'verified') return 'rgba(63, 185, 80, 0.45)';
  if (status === 'running') return 'rgba(76, 139, 245, 0.7)';
  return 'rgba(236, 239, 244, 0.12)';
}

export const DagTopology: React.FC<DagTopologyProps> = ({
  nodeStates,
  selectedAgentId,
  onSelectAgent,
}) => {
  return (
    <div className="dag-viewport" role="region" aria-label="Multi-agent DAG topology">
      <svg
        className="dag-svg"
        viewBox="0 0 1096 308"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <marker
            id="arrow-muted"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="rgba(236, 239, 244, 0.25)" />
          </marker>
          <marker
            id="arrow-active"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#4C8BF5" />
          </marker>
        </defs>

        {DAG_EDGES.map((edge) => {
          const fromPos = NODE_COORDS[edge.from];
          const toPos = NODE_COORDS[edge.to];
          const x1 = fromPos.x + NODE_W;
          const y1 = fromPos.y + NODE_H / 2;
          const x2 = toPos.x;
          const y2 = toPos.y + NODE_H / 2;
          const midX = (x1 + x2) / 2;

          const fromState = nodeStates[edge.from];
          const toState = nodeStates[edge.to];
          const isActive =
            fromState.status !== 'idle' && toState.status !== 'idle';

          const pathD = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2 - 4} ${y2}`;
          const labelY = (y1 + y2) / 2;

          return (
            <g key={`${edge.from}-${edge.to}`}>
              <path
                d={pathD}
                fill="none"
                stroke={isActive ? '#4C8BF5' : 'rgba(236, 239, 244, 0.16)'}
                strokeWidth={isActive ? 2 : 1.5}
                markerEnd={isActive ? 'url(#arrow-active)' : 'url(#arrow-muted)'}
              />
              <rect
                x={midX - 36}
                y={labelY - 17}
                width={72}
                height={15}
                rx={4}
                fill="#101318"
                stroke="rgba(236, 239, 244, 0.08)"
                strokeWidth={0.75}
              />
              <text
                x={midX}
                y={labelY - 7}
                textAnchor="middle"
                fill="#8B94A6"
                fontSize="9"
                fontFamily="IBM Plex Mono, monospace"
              >
                {edge.channel}
              </text>
            </g>
          );
        })}

        {AGENT_PIPELINE.map((bp, idx) => {
          const pos = NODE_COORDS[bp.id];
          const state = nodeStates[bp.id];
          const isSelected = selectedAgentId === bp.id;
          const dotFill = statusColor(state.status);
          const strokeColor = statusStroke(state.status, isSelected);

          return (
            <g
              key={bp.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={() => onSelectAgent(bp.id)}
              style={{ cursor: 'pointer' }}
              role="button"
              tabIndex={0}
              aria-label={`${bp.label}: ${state.status}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectAgent(bp.id);
                }
              }}
            >
              <rect
                width={NODE_W}
                height={NODE_H}
                rx={10}
                fill={isSelected ? '#232B38' : '#161B22'}
                stroke={strokeColor}
                strokeWidth={isSelected ? 2 : 1}
              />
              <circle cx={14} cy={18} r={4} fill={dotFill} />
              <text
                x={24}
                y={22}
                fill="#ECEFF4"
                fontSize="12"
                fontWeight="600"
                fontFamily="IBM Plex Sans, sans-serif"
              >
                {bp.shortLabel}
              </text>
              <text
                x={NODE_W - 10}
                y={22}
                textAnchor="end"
                fill="#727C8E"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                {`0${idx + 1}`}
              </text>
              <text
                x={12}
                y={44}
                fill="#A3ADBF"
                fontSize="11"
                fontFamily="IBM Plex Mono, monospace"
              >
                {state.status}
              </text>
              <line
                x1={12}
                y1={56}
                x2={NODE_W - 12}
                y2={56}
                stroke="rgba(236, 239, 244, 0.08)"
                strokeWidth={1}
              />
              <text
                x={12}
                y={72}
                fill="#A3ADBF"
                fontSize="11"
                fontFamily="IBM Plex Mono, monospace"
              >
                {`${state.latencyMs} ms`}
              </text>
              <text
                x={NODE_W - 12}
                y={72}
                textAnchor="end"
                fill="#727C8E"
                fontSize="11"
                fontFamily="IBM Plex Mono, monospace"
              >
                {`${state.tokensUsed} tok`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./usage-dashboard.module.css";
import { formatResetEta, useAgentTelemetry } from "./use-agent-telemetry";
import type { AgentStatus, TelemetryAgent, TelemetryLog } from "./types";

type ViewMode = "simple" | "detailed";
type LogFilter = "all" | "info" | "warning" | "error";
type IconName = "refresh" | "zap" | "activity" | "terminal" | "pause" | "play" | "trash" | "chevron" | "clock";

const statusLabel: Record<AgentStatus, string> = {
  active: "Streaming",
  standby: "Ready",
  warning: "Near limit",
  exceeded: "Exceeded",
};

const statusColor: Record<AgentStatus, string> = {
  active: "#10b981",
  standby: "#06b6d4",
  warning: "#f59e0b",
  exceeded: "#ef4444",
};

const modelNames: Record<string, string> = {
  "claude-ultra": "Claude Ultra",
  "codex-max": "Codex Max",
  "grok-bot": "Grok Bot",
  "gemini-google": "Gemini Google",
  "cursor-x-super": "Cursor X Super",
  "grok-x-super": "Grok X Super",
  "hermes-payg": "Hermes Pay-per-use",
  cognix: "COGNIX",
};

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  switch (name) {
    case "refresh":
      return <svg {...common}><path d="M20 7v5h-5" /><path d="M4.9 9A8 8 0 0 1 18.6 6L20 12M4 17v-5h5" /><path d="M19.1 15A8 8 0 0 1 5.4 18L4 12" /></svg>;
    case "zap":
      return <svg {...common}><path d="m13 2-3 8h7l-6 12 1-9H6l7-11Z" /></svg>;
    case "activity":
      return <svg {...common}><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>;
    case "terminal":
      return <svg {...common}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3m6 0h4" /></svg>;
    case "pause":
      return <svg {...common}><path d="M9 5v14M15 5v14" /></svg>;
    case "play":
      return <svg {...common}><path d="m8 5 12 7-12 7V5Z" /></svg>;
    case "trash":
      return <svg {...common}><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6" /></svg>;
    case "chevron":
      return <svg {...common}><path d="m6 9 6 6 6-6" /></svg>;
    case "clock":
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
  }
}

function BrandMark({ provider }: { provider: string }) {
  const first = provider === "Anthropic" ? "A" : provider === "OpenAI" ? "O" : provider === "Google" ? "G" : provider === "xAI" ? "X" : provider === "Cursor" ? "C" : "H";
  return <span className={styles.brandMark} data-provider={provider}>{first}</span>;
}

function ProgressRing({ agent }: { agent: TelemetryAgent }) {
  const radius = 47;
  const circumference = 2 * Math.PI * radius;
  const percentage = agent.type === "pay-per-use" ? 0 : Math.min(100, Math.max(0, agent.usedPercentage));
  const offset = circumference - (percentage / 100) * circumference;
  const color = statusColor[agent.status];

  return (
    <div className={styles.ringWrap}>
      <svg className={agent.isActivelyStreaming ? styles.glowingRing : styles.ring} viewBox="0 0 112 112" role="img" aria-label={agent.type === "pay-per-use" ? "Pay per use billing" : percentage.toFixed(1) + " percent used"}>
        <circle className={styles.ringTrack} cx="56" cy="56" r={radius} />
        {agent.type !== "pay-per-use" && (
          <circle
            className={styles.ringProgress}
            cx="56"
            cy="56"
            r={radius}
            stroke={color}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        )}
      </svg>
      <div className={styles.ringCenter}>
        <strong>{agent.type === "pay-per-use" ? "∞" : agent.resetEta}</strong>
        <span>{agent.type === "pay-per-use" ? "PAY-PER-USE" : "UNTIL RESET"}</span>
      </div>
    </div>
  );
}

function AgentCard({ agent }: { agent: TelemetryAgent }) {
  return (
    <article className={styles.agentCard} data-status={agent.status}>
      <div className={styles.cardTop}>
        <div className={styles.modelIdentity}>
          <BrandMark provider={agent.provider} />
          <div className={styles.modelNameWrap}>
            <h3>{agent.name}</h3>
            <span>{agent.provider}</span>
          </div>
        </div>
        <span className={styles.statusIndicator} data-status={agent.status} title={statusLabel[agent.status]} aria-label={statusLabel[agent.status]} />
      </div>
      <div className={styles.ringArea}>
        <ProgressRing agent={agent} />
      </div>
      <div className={styles.cardFooter}>
        <div className={styles.resetDate}>
          <Icon name="clock" size={12} />
          <span>{agent.resetTimestamp}</span>
        </div>
        <div className={styles.cardUsage}>
          <strong>{agent.type === "pay-per-use" ? "Billed per call" : agent.usedPercentage.toFixed(1) + "% used"}</strong>
          <span className={styles.statusText} data-status={agent.status}>{statusLabel[agent.status]}</span>
        </div>
      </div>
    </article>
  );
}

function PaceScatter({ agents }: { agents: TelemetryAgent[] }) {
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const selected = agents.find((agent) => agent.id === selectedModelId) ?? null;
  const quotaAgents = agents.filter((agent) => agent.type === "quota");
  const left = 54;
  const top = 28;
  const plotWidth = 476;
  const plotHeight = 248;
  const xFor = (value: number) => left + (value / 100) * plotWidth;
  const yFor = (value: number) => top + ((100 - value) / 100) * plotHeight;
  const ticks = [0, 20, 40, 60, 80, 100];

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeading}>
        <div>
          <h2>Pace Scatter Analysis</h2>
          <p>Are you using it faster than the window passes?</p>
        </div>
        <span className={styles.chartLegend}><i /> On pace</span>
      </div>
      <div className={styles.scatterWrap}>
        <svg className={styles.scatter} viewBox="0 0 560 340" role="img" aria-label="Scatter chart comparing quota used percentage against time elapsed percentage">
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={left} y1={yFor(tick)} x2={left + plotWidth} y2={yFor(tick)} className={styles.gridLine} />
              <line x1={xFor(tick)} y1={top} x2={xFor(tick)} y2={top + plotHeight} className={styles.gridLine} />
              <text x={left - 12} y={yFor(tick) + 4} textAnchor="end" className={styles.axisTick}>{tick}</text>
              <text x={xFor(tick)} y={top + plotHeight + 22} textAnchor="middle" className={styles.axisTick}>{tick}</text>
            </g>
          ))}
          <line x1={left} y1={top + plotHeight} x2={left + plotWidth} y2={top} className={styles.axisLine} />
          <path d={"M " + left + " " + yFor(0) + " L " + (left + plotWidth) + " " + yFor(100)} className={styles.paceLine} />
          <text x="72" y="50" className={styles.zoneLabel}>Using faster than time</text>
          <text x="385" y="261" className={styles.zoneLabel}>Room to spare</text>
          <text x="470" y="83" className={styles.paceLabel}>ON PACE</text>
          <text x="293" y="329" textAnchor="middle" className={styles.axisTitle}>TIME ELAPSED %</text>
          <text x="14" y="155" textAnchor="middle" transform="rotate(-90 14 155)" className={styles.axisTitle}>LIMIT USED %</text>
          {quotaAgents.map((agent) => {
            const cx = xFor(agent.timeElapsedPct);
            const cy = yFor(agent.usedPercentage);
            const isSelected = selectedModelId === agent.id;
            return (
              <g
                key={agent.id}
                role="button"
                tabIndex={0}
                aria-label={agent.name + ": " + agent.usedPercentage.toFixed(1) + "% used, " + agent.currentTokensPerSec + " tokens per second, reset in " + agent.resetEta}
                onMouseEnter={() => setSelectedModelId(agent.id)}
                onMouseLeave={() => setSelectedModelId(null)}
                onFocus={() => setSelectedModelId(agent.id)}
                onBlur={() => setSelectedModelId(null)}
                onClick={() => setSelectedModelId(isSelected ? null : agent.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedModelId(isSelected ? null : agent.id);
                  }
                }}
              >
                {isSelected && <circle cx={cx} cy={cy} r="13" fill={statusColor[agent.status]} opacity=".16" />}
                <circle cx={cx} cy={cy} r={isSelected ? 6.5 : 5.5} fill={statusColor[agent.status]} stroke="#0b0f17" strokeWidth="2" className={styles.scatterDot} />
                <title>{agent.name} · {agent.usedPercentage.toFixed(1)}% used · {agent.currentTokensPerSec ?? 0} tok/s</title>
              </g>
            );
          })}
        </svg>
        {selected && (
          <div className={styles.chartTooltip} role="status">
            <strong>{selected.name}</strong>
            <span><b>{selected.usedPercentage.toFixed(1)}%</b> limit used</span>
            <span><b>{selected.currentTokensPerSec ?? 0}</b> tok/s · reset in {selected.resetEta}</span>
          </div>
        )}
      </div>
      <div className={styles.chartFooter}>
        <span><i className={styles.dotActive} /> Above pace = elevated risk</span>
        <span><i className={styles.dotCyan} /> Below pace = runway remaining</span>
      </div>
    </section>
  );
}

function ResetRunway({ agents }: { agents: TelemetryAgent[] }) {
  const sorted = useMemo(() => [...agents].sort((a, b) => {
    if (a.resetRemainingSeconds === null) return b.resetRemainingSeconds === null ? 0 : 1;
    if (b.resetRemainingSeconds === null) return -1;
    return a.resetRemainingSeconds - b.resetRemainingSeconds;
  }), [agents]);

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeading}>
        <div>
          <h2>Reset Runway Matrix</h2>
          <p>Time until each limit refills, soonest first</p>
        </div>
        <span className={styles.matrixCount}>{agents.length} agents</span>
      </div>
      <div className={styles.matrixHeader}>
        <span>PROVIDER / TIER</span>
        <span>CAPACITY USED</span>
        <span>RESET ETA</span>
        <span>USED</span>
      </div>
      <div className={styles.matrixRows}>
        {sorted.map((agent) => (
          <div className={styles.matrixRow} key={agent.id}>
            <div className={styles.matrixProvider}>
              <BrandMark provider={agent.provider} />
              <div><strong>{agent.name}</strong><span>{agent.provider}</span></div>
            </div>
            <div className={styles.matrixProgress}>
              {agent.type === "pay-per-use" ? (
                <div className={styles.paygTrack}><span>Usage-based billing</span></div>
              ) : (
                <div
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-label={agent.name + " quota used"}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(agent.usedPercentage)}
                >
                  <span
                    className={agent.isActivelyStreaming ? styles.animatedProgress : styles.progressFill}
                    data-status={agent.status}
                    style={{ width: agent.usedPercentage + "%" }}
                  />
                </div>
              )}
            </div>
            <div><span className={styles.etaBadge} data-status={agent.status}>{agent.type === "pay-per-use" ? "∞" : formatResetEta(agent.resetRemainingSeconds) + " est."}</span></div>
            <strong className={styles.matrixPercent}>{agent.type === "pay-per-use" ? "—" : agent.usedPercentage.toFixed(1) + "%"}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function TelemetryTerminal({
  logs,
  onClear,
}: {
  logs: TelemetryLog[];
  onClear: () => void;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const [filter, setFilter] = useState<LogFilter>("all");
  const [paused, setPaused] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const visibleLogs = useMemo(() => filter === "all" ? logs : logs.filter((log) => log.type === filter), [filter, logs]);

  useEffect(() => {
    if (!paused && isOpen && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [visibleLogs, paused, isOpen]);

  const filters: Array<{ id: LogFilter; label: string }> = [
    { id: "all", label: "ALL" },
    { id: "info", label: "INFO" },
    { id: "warning", label: "WARN" },
    { id: "error", label: "ERROR" },
  ];

  return (
    <section className={styles.terminalPanel}>
      <div className={styles.terminalHeader}>
        <button type="button" className={styles.terminalTitleButton} onClick={() => setIsOpen((value) => !value)} aria-expanded={isOpen}>
          <span className={styles.terminalIcon}><Icon name="terminal" size={16} /></span>
          <span><strong>Telemetry Log</strong><small>Live execution events · {logs.length} retained</small></span>
          <span className={styles.terminalChevron} data-open={isOpen}><Icon name="chevron" /></span>
        </button>
        <div className={styles.terminalControls}>
          <div className={styles.filterTabs} role="group" aria-label="Filter telemetry logs">
            {filters.map((item) => (
              <button key={item.id} type="button" data-active={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}</button>
            ))}
          </div>
          <button type="button" className={styles.iconButton} onClick={() => setPaused((value) => !value)} aria-label={paused ? "Resume auto-scroll" : "Pause auto-scroll"} title={paused ? "Resume auto-scroll" : "Pause auto-scroll"}>
            <Icon name={paused ? "play" : "pause"} size={14} />
            <span>{paused ? "Resume" : "Pause scroll"}</span>
          </button>
          <button type="button" className={styles.iconButton} onClick={onClear} aria-label="Clear logs"><Icon name="trash" size={14} /><span>Clear</span></button>
        </div>
      </div>
      {isOpen && (
        <div className={styles.terminalBody} ref={listRef} aria-live="polite" aria-label="Telemetry events">
          {visibleLogs.length === 0 ? (
            <div className={styles.emptyLogs}>No events match this filter.</div>
          ) : visibleLogs.map((log) => (
            <div className={styles.logLine} key={log.id}>
              <time>[{log.timestamp}]</time>
              <span className={styles.logLevel} data-level={log.type}>[{log.type === "warning" ? "WARN" : log.type.toUpperCase()}]</span>
              <span className={styles.logModel}>[{modelNames[log.modelId] ?? log.modelId}]</span>
              <span className={styles.logMessage}>{log.message}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default function UsageDashboard() {
  const { agents, logs, burstActive, startLoadBurst, refresh, clearLogs } = useAgentTelemetry();
  const [view, setView] = useState<ViewMode>("detailed");
  const streamingAgent = agents.find((agent) => agent.isActivelyStreaming && (agent.currentTokensPerSec ?? 0) > 0);
  const soonestReset = agents
    .filter((agent) => agent.type === "quota" && agent.resetRemainingSeconds !== null)
    .sort((a, b) => (a.resetRemainingSeconds ?? Infinity) - (b.resetRemainingSeconds ?? Infinity))[0];
  const warningCount = agents.filter((agent) => agent.status === "warning").length;
  const exceededCount = agents.filter((agent) => agent.status === "exceeded").length;

  const healthSummary = exceededCount > 0
    ? exceededCount + " limit" + (exceededCount === 1 ? "" : "s") + " exceeded"
    : warningCount > 0
      ? warningCount + " model" + (warningCount === 1 ? "" : "s") + " nearing limit"
      : "Limits normal";

  return (
    <main className={styles.usageShell}>
      <div className={styles.pageGlow} aria-hidden="true" />
      <div className={styles.dashboard}>
        <header className={styles.header}>
          <div className={styles.headerBrand}>
            <a href="/admin" className={styles.backLink}>← System Admin</a>
            <div className={styles.titleLine}>
              <h1>Usage</h1>
              <span className={styles.liveBadge}>7 AI AGENTS <i /> REAL-TIME TELEMETRY</span>
            </div>
            <p>Quota posture, token velocity, and reset runway across connected model agents.</p>
          </div>
          <div className={styles.headerActions}>
            <div className={styles.viewToggle} role="group" aria-label="Dashboard layout">
              <button type="button" data-active={view === "simple"} onClick={() => setView("simple")}>Simple</button>
              <button type="button" data-active={view === "detailed"} onClick={() => setView("detailed")}>Detailed</button>
            </div>
            <button type="button" className={styles.burstButton} onClick={startLoadBurst} data-active={burstActive}>
              <Icon name="zap" size={15} /> {burstActive ? "Burst running…" : "Simulate Load Burst"}
            </button>
            <span className={styles.connectionPill} title="Local browser simulation. No provider API quota feed is connected."><i /> SIMULATION ACTIVE</span>
            <button type="button" className={styles.refreshButton} onClick={refresh} aria-label="Refresh telemetry simulation" title="Refresh telemetry simulation">
              <Icon name="refresh" size={16} /><span>Refresh</span>
            </button>
          </div>
        </header>

        <section className={styles.telemetryBar} aria-live="polite">
          <span className={styles.livePulse}><i /></span>
          <strong>{healthSummary}</strong>
          <span className={styles.barDivider} />
          <span>{streamingAgent ? streamingAgent.name + " streaming @ " + (streamingAgent.currentTokensPerSec ?? 0) + " tok/s" : "No active token stream"}</span>
          <span className={styles.barDivider} />
          <span>Next reset: {soonestReset ? soonestReset.name + " in " + soonestReset.resetEta : "No scheduled reset"}</span>
          {burstActive && <span className={styles.burstActiveLabel}>LOAD BURST</span>}
        </section>

        <section className={styles.statGrid} aria-label="Usage overview">
          <div className={styles.statCard}><span>Quota agents</span><strong>{agents.filter((agent) => agent.type === "quota").length}</strong><small>Across 5 providers</small></div>
          <div className={styles.statCard}><span>Active streams</span><strong className={styles.statGreen}>{agents.filter((agent) => agent.isActivelyStreaming).length}</strong><small>Live token pulses (simulated)</small></div>
          <div className={styles.statCard}><span>Near / over limit</span><strong className={warningCount + exceededCount > 0 ? styles.statAmber : ""}>{warningCount + exceededCount}</strong><small>{warningCount} warning · {exceededCount} exceeded</small></div>
          <div className={styles.statCard}><span>Billing modes</span><strong>6 + 1</strong><small>Quota windows + pay-per-use</small></div>
        </section>

        <section className={styles.sectionHeader}>
          <div><h2>Agent quota overview</h2><p>Live usage windows and time to reset</p></div>
          <span className={styles.sectionHint}><Icon name="activity" size={14} /> Updates every second</span>
        </section>

        <section className={styles.agentGrid} aria-label="AI agent quota cards">
          {agents.map((agent) => <AgentCard key={agent.id} agent={agent} />)}
        </section>

        {view === "detailed" && (
          <section className={styles.analyticsGrid}>
            <PaceScatter agents={agents} />
            <ResetRunway agents={agents} />
          </section>
        )}

        <TelemetryTerminal logs={logs} onClear={clearLogs} />

        <footer className={styles.footer}>
          <span><b>COGNIX</b> · Operations telemetry workspace</span>
          <span>Simulation mode — values are generated in this browser and are not provider-reported quotas.</span>
        </footer>
      </div>
    </main>
  );
}

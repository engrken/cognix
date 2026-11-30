"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentStatus, TelemetryAgent, TelemetryLog } from "./types";

type AgentSeed = {
  id: string;
  name: string;
  provider: string;
  type: "quota" | "pay-per-use";
  used: number;
  elapsed: number;
  remainingSeconds: number | null;
  windowSeconds: number | null;
  status: AgentStatus;
  streaming: boolean;
  tokensPerSecond: number;
};

const SEEDS: AgentSeed[] = [
  { id: "claude-ultra", name: "Claude Ultra", provider: "Anthropic", type: "quota", used: 63, elapsed: 54, remainingSeconds: 4 * 3600 + 24 * 60, windowSeconds: 8 * 3600, status: "active", streaming: true, tokensPerSecond: 34 },
  { id: "codex-max", name: "Codex Max", provider: "OpenAI", type: "quota", used: 42, elapsed: 35, remainingSeconds: 2 * 86400, windowSeconds: 3 * 86400, status: "active", streaming: true, tokensPerSecond: 21 },
  { id: "grok-bot", name: "Grok Bot", provider: "xAI", type: "quota", used: 78, elapsed: 68, remainingSeconds: 32 * 3600, windowSeconds: 48 * 3600, status: "active", streaming: true, tokensPerSecond: 48 },
  { id: "gemini-google", name: "Gemini Google", provider: "Google", type: "quota", used: 88, elapsed: 82, remainingSeconds: 84 * 60, windowSeconds: 8 * 3600, status: "warning", streaming: false, tokensPerSecond: 0 },
  { id: "cursor-x-super", name: "Cursor X Super", provider: "Cursor", type: "quota", used: 34, elapsed: 22, remainingSeconds: 4 * 3600 + 24 * 60, windowSeconds: 6 * 3600, status: "active", streaming: true, tokensPerSecond: 16 },
  { id: "grok-x-super", name: "Grok X Super", provider: "xAI", type: "quota", used: 17, elapsed: 14, remainingSeconds: 48 * 3600, windowSeconds: 7 * 86400, status: "standby", streaming: false, tokensPerSecond: 0 },
  { id: "hermes-payg", name: "Hermes Pay-per-use", provider: "Hermes", type: "pay-per-use", used: 0, elapsed: 0, remainingSeconds: null, windowSeconds: null, status: "active", streaming: true, tokensPerSecond: 7 },
];

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function formatResetEta(seconds: number | null) {
  if (seconds === null) return "∞";
  const safe = Math.max(0, Math.floor(seconds));
  const days = Math.floor(safe / 86_400);
  const hours = Math.floor((safe % 86_400) / 3_600);
  const minutes = Math.floor((safe % 3_600) / 60);
  if (days > 0) return days + "d " + hours + "h";
  if (hours > 0) return hours + "h " + minutes + "m";
  return minutes + "m";
}

function formatResetTimestamp(seconds: number | null, now = Date.now()) {
  if (seconds === null) return "No scheduled reset";
  return new Date(now + seconds * 1000).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).replace(",", " ·");
}

function createAgents(): TelemetryAgent[] {
  const now = Date.now();
  return SEEDS.map((seed) => ({
    id: seed.id,
    name: seed.name,
    provider: seed.provider,
    type: seed.type,
    usedPercentage: seed.used,
    timeElapsedPct: seed.elapsed,
    resetEta: formatResetEta(seed.remainingSeconds),
    resetTimestamp: formatResetTimestamp(seed.remainingSeconds, now),
    status: seed.status,
    currentTokensPerSec: seed.tokensPerSecond,
    isActivelyStreaming: seed.streaming,
    resetRemainingSeconds: seed.remainingSeconds,
    resetWindowSeconds: seed.windowSeconds,
  }));
}

function logTimestamp(date = new Date()) {
  return date.toLocaleTimeString("en-PH", {
    timeZone: "Asia/Manila",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function createLog(modelId: string, type: TelemetryLog["type"], message: string): TelemetryLog {
  return {
    id: (typeof crypto !== "undefined" && "randomUUID" in crypto) ? crypto.randomUUID() : String(Date.now()) + Math.random(),
    timestamp: logTimestamp(),
    modelId,
    type,
    message,
  };
}

const INITIAL_LOGS: Array<{ modelId: string; type: TelemetryLog["type"]; message: string }> = [
  { modelId: "claude-ultra", type: "info", message: "Claude Ultra stream opened · 34 tok/s" },
  { modelId: "gemini-google", type: "warning", message: "Gemini quota at 88% · reset window approaching" },
  { modelId: "codex-max", type: "info", message: "Codex Max request completed · usage within expected pace" },
  { modelId: "grok-bot", type: "info", message: "Grok Bot stream active · 48 tok/s" },
  { modelId: "hermes-payg", type: "info", message: "Hermes pay-per-use agent ready · billed per call" },
];

export function useAgentTelemetry() {
  const [agents, setAgents] = useState<TelemetryAgent[]>(createAgents);
  const [logs, setLogs] = useState<TelemetryLog[]>(() => INITIAL_LOGS.map((entry) => createLog(entry.modelId, entry.type, entry.message)));
  const [burstActive, setBurstActive] = useState(false);
  const agentsRef = useRef(agents);
  const burstUntilRef = useRef(0);

  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      const isBurst = now < burstUntilRef.current;
      setBurstActive(isBurst);
      const resetEvents: Array<{ id: string; name: string }> = [];

      const nextAgents = agentsRef.current.map((agent) => {
        if (agent.type === "pay-per-use") {
          const streaming = Math.random() > 0.12;
          return {
            ...agent,
            isActivelyStreaming: streaming,
            currentTokensPerSec: streaming ? Math.round(5 + Math.random() * (isBurst ? 110 : 36)) : 0,
            resetEta: "∞",
            resetTimestamp: "No scheduled reset",
          };
        }

        const remaining = Math.max(0, (agent.resetRemainingSeconds ?? 0) - 1);
        const didReset = remaining === 0;
        if (didReset) resetEvents.push({ id: agent.id, name: agent.name });
        const streamChance = agent.status === "exceeded" ? 0.08 : 0.78;
        const streaming = Math.random() < streamChance;
        const tokensPerSecond = streaming ? Math.round(8 + Math.random() * (isBurst ? 150 : 54)) : 0;
        const pulse = streaming ? tokensPerSecond / 1_350 * (isBurst ? 5 : 1) : 0;
        const usedPercentage = didReset ? 1.2 : clamp(agent.usedPercentage + pulse, 0, 100);
        const timeElapsedPct = didReset
          ? 0
          : clamp(agent.timeElapsedPct + 100 / Math.max(1, agent.resetWindowSeconds ?? 3600), 0, 100);
        const status: AgentStatus = usedPercentage >= 100
          ? "exceeded"
          : usedPercentage >= 85
            ? "warning"
            : streaming
              ? "active"
              : "standby";
        const resetRemainingSeconds = didReset ? (agent.resetWindowSeconds ?? 3600) : remaining;

        return {
          ...agent,
          usedPercentage,
          timeElapsedPct,
          resetRemainingSeconds,
          resetEta: formatResetEta(resetRemainingSeconds),
          resetTimestamp: formatResetTimestamp(resetRemainingSeconds, now),
          status,
          currentTokensPerSec: tokensPerSecond,
          isActivelyStreaming: streaming,
        };
      });

      agentsRef.current = nextAgents;
      setAgents(nextAgents);

      if (resetEvents.length > 0) {
        setLogs((current) => [
          ...current,
          ...resetEvents.map((item) => createLog(item.id, "info", item.name + " quota window reset · capacity restored")),
        ].slice(-120));
      }
    }, 1000);

    const heartbeatId = window.setInterval(() => {
      setLogs((current) => [
        ...current,
        createLog("cognix", "info", "Telemetry heartbeat · " + agentsRef.current.filter((agent) => agent.isActivelyStreaming).length + " streams active"),
      ].slice(-120));
    }, 12_000);

    return () => {
      window.clearInterval(intervalId);
      window.clearInterval(heartbeatId);
    };
  }, []);

  const startLoadBurst = useCallback(() => {
    burstUntilRef.current = Date.now() + 10_000;
    setBurstActive(true);
    setLogs((current) => [
      ...current,
      createLog("cognix", "warning", "Simulation load burst started · elevated token pulses for 10 seconds"),
    ].slice(-120));
  }, []);

  const refresh = useCallback(() => {
    const next = createAgents();
    agentsRef.current = next;
    setAgents(next);
    burstUntilRef.current = 0;
    setBurstActive(false);
    setLogs((current) => [
      ...current,
      createLog("cognix", "info", "Telemetry simulation refreshed · baseline fixture restored"),
    ].slice(-120));
  }, []);

  const clearLogs = useCallback(() => setLogs([]), []);

  return { agents, logs, burstActive, startLoadBurst, refresh, clearLogs };
}

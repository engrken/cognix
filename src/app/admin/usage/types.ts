export type AgentStatus = "active" | "standby" | "warning" | "exceeded";
export type BillingType = "quota" | "pay-per-use";

export interface AIModelUsage {
  id: string;
  name: string;
  provider: string;
  type: BillingType;
  usedPercentage: number;
  timeElapsedPct: number;
  resetEta: string;
  resetTimestamp: string;
  status: AgentStatus;
  currentTokensPerSec?: number;
  isActivelyStreaming?: boolean;
}

/** Runtime-only fields used to animate reset windows without changing the public usage contract. */
export interface TelemetryAgent extends AIModelUsage {
  resetRemainingSeconds: number | null;
  resetWindowSeconds: number | null;
}

export interface TelemetryLog {
  id: string;
  timestamp: string;
  modelId: string;
  type: "info" | "warning" | "error";
  message: string;
}

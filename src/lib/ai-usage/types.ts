export type AccountConnectionState =
  | "connected"
  | "not_configured"
  | "unsupported"
  | "error";

export interface UsageTotals {
  requests: number | null;
  billableRequestUnits: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  costUsd: number | null;
  creditBalanceUsd: number | null;
  tokenPassBalanceUsd: number | null;
  tokenPassResetsAt: string | null;
  lifetimeSpendUsd: number | null;
  includedRequests: number | null;
  usageBasedRequests: number | null;
}

export interface ModelUsageBreakdown {
  model: string;
  requests: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
}

export interface AccountUsageSource {
  id: string;
  name: string;
  product: string;
  state: AccountConnectionState;
  accountScope: string;
  message: string;
  lastCheckedAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  recommendedRefreshSeconds: number;
  totals: UsageTotals;
  models: ModelUsageBreakdown[];
  documentationUrl?: string;
}

export interface SubscriptionAvailability {
  id: string;
  name: string;
  planType: string;
  state: "connected" | "not_exposed" | "not_configured";
  message: string;
  usageUrl?: string;
}

export interface CognixModelUsage {
  available: boolean;
  periodStart: string;
  periodEnd: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  byProvider: Array<{
    provider: string;
    requests: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  }>;
  note: string;
}

export interface AccountUsageSnapshot {
  generatedAt: string;
  apiAccounts: AccountUsageSource[];
  subscriptions: SubscriptionAvailability[];
  cognixModelUsage: CognixModelUsage;
  warnings: string[];
}

"use client";

import styles from "./usage-dashboard.module.css";
import { useAccountTelemetry } from "./use-agent-telemetry";
import type {
  AccountConnectionState,
  AccountUsageSource,
  SubscriptionAvailability,
} from "@/lib/ai-usage/types";

type IconName = "refresh" | "activity" | "database" | "wallet" | "key" | "external" | "shield" | "clock" | "alert";

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };
  switch (name) {
    case "refresh":
      return <svg {...common}><path d="M20 7v5h-5" /><path d="M4.9 9A8 8 0 0 1 18.6 6L20 12M4 17v-5h5" /><path d="M19.1 15A8 8 0 0 1 5.4 18L4 12" /></svg>;
    case "activity":
      return <svg {...common}><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>;
    case "database":
      return <svg {...common}><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></svg>;
    case "wallet":
      return <svg {...common}><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H20v16H6.5A2.5 2.5 0 0 1 4 17.5z" /><path d="M4 7h16M15 13h5" /><circle cx="15" cy="13" r=".6" fill="currentColor" /></svg>;
    case "key":
      return <svg {...common}><circle cx="8" cy="15" r="5" /><path d="m11.5 11.5 8-8 2 2-2 2 2 2-3 3-2-2-3.5 3.5" /></svg>;
    case "external":
      return <svg {...common}><path d="M14 4h6v6m0-6-9 9" /><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6" /></svg>;
    case "shield":
      return <svg {...common}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /><path d="m9 12 2 2 4-4" /></svg>;
    case "clock":
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case "alert":
      return <svg {...common}><path d="m10.3 3.9-8 14a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4m0 4h.01" /></svg>;
  }
}

function formatNumber(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

function formatUsd(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: value < 0.01 && value > 0 ? 6 : 2,
    maximumFractionDigits: 6,
  }).format(value);
}

function formatDate(value: string | null | undefined) {
  if (!value) return "Not reported";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Not reported";
  return date.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function stateLabel(state: AccountConnectionState | SubscriptionAvailability["state"]) {
  switch (state) {
    case "connected": return "Connected";
    case "not_configured": return "Not configured";
    case "unsupported": return "Unsupported";
    case "not_exposed": return "Not exposed by provider";
    case "error": return "Connection error";
  }
}

function StatePill({ state }: { state: AccountConnectionState | SubscriptionAvailability["state"] }) {
  return <span className={styles.statePill} data-state={state}>{stateLabel(state)}</span>;
}

function Metric({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className={styles.metric}>
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}

function AccountCard({ source }: { source: AccountUsageSource }) {
  const totals = source.totals;
  const hasRealMetrics = source.state === "connected" && [
    totals.requests,
    totals.billableRequestUnits,
    totals.inputTokens,
    totals.outputTokens,
    totals.totalTokens,
    totals.costUsd,
    totals.creditBalanceUsd,
    totals.tokenPassBalanceUsd,
    totals.lifetimeSpendUsd,
    totals.includedRequests,
    totals.usageBasedRequests,
  ].some((value) => value !== null);
  return (
    <article className={styles.accountCard}>
      <div className={styles.accountHeader}>
        <div className={styles.accountIdentity}>
          <span className={styles.providerGlyph} data-provider={source.id}>{source.name.slice(0, 1)}</span>
          <div>
            <h3>{source.name}</h3>
            <p>{source.product}</p>
          </div>
        </div>
        <StatePill state={source.state} />
      </div>
      <p className={styles.accountScope}>{source.accountScope}</p>
      {hasRealMetrics && (
        <div className={styles.accountMetrics}>
          <Metric label={source.id === "cursor-team" ? "Raw usage events · 7 days" : "Requests · 7 days"} value={formatNumber(totals.requests)} />
          <Metric label="Input tokens" value={formatNumber(totals.inputTokens)} />
          <Metric label="Output tokens" value={formatNumber(totals.outputTokens)} />
          <Metric label="API cost · 7 days" value={formatUsd(totals.costUsd)} />
          {totals.includedRequests !== null && (
            <Metric label="Included requests" value={formatNumber(totals.includedRequests)} note="Team allowance usage" />
          )}
          {totals.usageBasedRequests !== null && (
            <Metric label="Usage-based requests" value={formatNumber(totals.usageBasedRequests)} />
          )}
          {totals.billableRequestUnits !== null && (
            <Metric label="Billable request units" value={formatNumber(totals.billableRequestUnits)} note="Summed from Cursor usage events" />
          )}
          {totals.creditBalanceUsd !== null && (
            <Metric label="Credit balance" value={formatUsd(totals.creditBalanceUsd)} note="Vercel Gateway credits; excludes Token Pass" />
          )}
          {totals.tokenPassBalanceUsd !== null && (
            <Metric label="Token Pass remaining" value={formatUsd(totals.tokenPassBalanceUsd)} note={totals.tokenPassResetsAt ? "Resets " + formatDate(totals.tokenPassResetsAt) : "Active Token Pass credit"} />
          )}
          {totals.lifetimeSpendUsd !== null && (
            <Metric label="Lifetime spend" value={formatUsd(totals.lifetimeSpendUsd)} />
          )}
        </div>
      )}
      <p className={styles.accountMessage} data-state={source.state}>
        {source.message}
      </p>
      {hasRealMetrics && source.models.length > 0 && (
        <details className={styles.modelBreakdown}>
          <summary>Model breakdown <span>{source.models.length} models</span></summary>
          <div className={styles.modelRows}>
            {source.models.map((model) => (
              <div className={styles.modelRow} key={model.model}>
                <span>{model.model}</span>
                <span>{formatNumber(model.requests)} requests</span>
                <span>{formatNumber(
                  model.inputTokens !== null && model.outputTokens !== null
                    ? model.inputTokens + model.outputTokens
                    : null
                )} tokens</span>
                <span>{formatUsd(model.costUsd)}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      <div className={styles.accountFooter}>
        <span>Last checked: {formatDate(source.lastCheckedAt)}</span>
        <span>Refresh target: {Math.round(source.recommendedRefreshSeconds / 60)} min</span>
        {source.documentationUrl && (
          <a href={source.documentationUrl} target="_blank" rel="noreferrer">
            Provider details <Icon name="external" size={12} />
          </a>
        )}
      </div>
    </article>
  );
}

function SubscriptionCard({ item }: { item: SubscriptionAvailability }) {
  return (
    <article className={styles.subscriptionCard}>
      <div className={styles.subscriptionTop}>
        <div>
          <h3>{item.name}</h3>
          <span>{item.planType}</span>
        </div>
        <StatePill state={item.state} />
      </div>
      <p>{item.message}</p>
      {item.usageUrl && (
        <a href={item.usageUrl} target="_blank" rel="noreferrer">
          Open provider usage page <Icon name="external" size={12} />
        </a>
      )}
    </article>
  );
}

function LoadingState() {
  return (
    <div className={styles.loadingGrid} aria-label="Loading real account usage">
      {Array.from({ length: 5 }, (_, index) => <div className={styles.loadingCard} key={index} />)}
    </div>
  );
}

export default function UsageDashboard() {
  const { snapshot, loading, refreshing, error, refresh } = useAccountTelemetry();
  const connected = snapshot?.apiAccounts.filter((source) => source.state === "connected").length ?? 0;
  const actualSources = snapshot?.apiAccounts.filter((source) => source.state === "connected") ?? [];
  const requestValues = actualSources.map((source) => source.totals.requests).filter((value): value is number => value !== null);
  const inputValues = actualSources.map((source) => source.totals.inputTokens).filter((value): value is number => value !== null);
  const outputValues = actualSources.map((source) => source.totals.outputTokens).filter((value): value is number => value !== null);
  const costValues = actualSources.map((source) => source.totals.costUsd).filter((value): value is number => value !== null);
  const hasRequests = requestValues.length > 0;
  const hasTokens = inputValues.length > 0 || outputValues.length > 0;
  const requestCount = requestValues.reduce((sum, value) => sum + value, 0);
  const inputTokens = inputValues.reduce((sum, value) => sum + value, 0);
  const outputTokens = outputValues.reduce((sum, value) => sum + value, 0);
  const apiCost = costValues.reduce((sum, value) => sum + value, 0);
  const hasCost = costValues.length > 0;
  const subscriptionConnected = snapshot?.subscriptions.filter((item) => item.state === "connected").length ?? 0;
  const notExposed = snapshot?.subscriptions.filter((item) => item.state === "not_exposed").length ?? 0;

  return (
    <main className={styles.usageShell}>
      <div className={styles.pageGlow} aria-hidden="true" />
      <div className={styles.dashboard}>
        <header className={styles.header}>
          <div className={styles.headerBrand}>
            <a href="/admin" className={styles.backLink}>← System Admin</a>
            <div className={styles.titleLine}>
              <h1>Usage</h1>
              <span className={styles.liveBadge}><i /> ACCOUNT-BACKED MONITORING</span>
            </div>
            <p>Provider-reported usage where available, verified API connections, and subscription visibility across your AI accounts.</p>
          </div>
          <div className={styles.headerActions}>
            <span className={styles.connectionPill} data-state={connected > 0 ? "connected" : "not_configured"}>
              <i /> {connected} API source{connected === 1 ? "" : "s"} connected
            </span>
            <button type="button" className={styles.refreshButton} onClick={refresh} disabled={refreshing}>
              <Icon name="refresh" size={15} /> {refreshing ? "Refreshing…" : "Refresh accounts"}
            </button>
          </div>
        </header>

        <section className={styles.telemetryBar}>
          <span className={styles.livePulse}><i /></span>
          <strong>{snapshot ? "Provider account checks completed" : "Waiting for account checks"}</strong>
          <span className={styles.barDivider} />
          <span>Last update: {formatDate(snapshot?.generatedAt)}</span>
          <span className={styles.barDivider} />
          <span>Auto-refresh: every 5 minutes · Cursor Team data is cached for 1 hour</span>
          <span className={styles.freshnessNote}>No simulated values</span>
        </section>

        {error && (
          <div className={styles.errorBanner} role="alert">
            <Icon name="alert" size={16} />
            <span>{error}</span>
            <button type="button" onClick={refresh}>Retry</button>
          </div>
        )}

        <section className={styles.statGrid} aria-label="Actual usage overview">
          <div className={styles.statCard}>
            <span>Connected API sources</span>
            <strong>{loading && !snapshot ? "…" : connected}</strong>
            <small>Provider reports or verified API-key access</small>
          </div>
          <div className={styles.statCard}>
            <span>API requests · 7 days</span>
            <strong>{loading && !snapshot ? "…" : hasRequests ? formatNumber(requestCount) : "—"}</strong>
            <small>Only providers that return request totals</small>
          </div>
          <div className={styles.statCard}>
            <span>API tokens · 7 days</span>
            <strong>{loading && !snapshot ? "…" : hasTokens ? formatNumber(inputTokens + outputTokens) : "—"}</strong>
            <small>{inputValues.length ? formatNumber(inputTokens) : "—"} input · {outputValues.length ? formatNumber(outputTokens) : "—"} output</small>
          </div>
          <div className={styles.statCard}>
            <span>Reported API cost · 7 days</span>
            <strong>{loading && !snapshot ? "…" : (hasCost ? formatUsd(apiCost) : "—")}</strong>
            <small>Only provider costs that returned a value</small>
          </div>
        </section>

        <section className={styles.sectionHeader}>
          <div>
            <h2>API account usage</h2>
            <p>Provider usage reports where available; simple key checks where account-wide quotas are not exposed.</p>
          </div>
          <span className={styles.sectionHint}><Icon name="shield" size={14} /> Admin-session protected</span>
        </section>

        {loading && !snapshot ? <LoadingState /> : (
          <section className={styles.accountGrid} aria-label="Provider API account usage">
            {snapshot?.apiAccounts.map((source) => <AccountCard key={source.id} source={source} />)}
          </section>
        )}

        <section className={styles.sectionHeader}>
          <div>
            <h2>Personal subscription allowances</h2>
            <p>Separate from developer API billing. No quota percentages are shown without a supported account endpoint.</p>
          </div>
          <span className={styles.sectionHint}>{subscriptionConnected} connected · {notExposed} not exposed</span>
        </section>
        <section className={styles.subscriptionGrid} aria-label="Personal AI subscription account availability">
          {snapshot?.subscriptions.map((item) => <SubscriptionCard key={item.id} item={item} />)}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <h2>Cognix model activity</h2>
              <p>Successful model calls made by Cognix itself during the last 7 days.</p>
            </div>
            <StatePill state={snapshot?.cognixModelUsage.available ? "connected" : "not_configured"} />
          </div>
          {snapshot?.cognixModelUsage.available ? (
            <>
              <div className={styles.cognixTotals}>
                <Metric label="Requests" value={formatNumber(snapshot.cognixModelUsage.requests)} />
                <Metric label="Input tokens" value={formatNumber(snapshot.cognixModelUsage.inputTokens)} />
                <Metric label="Output tokens" value={formatNumber(snapshot.cognixModelUsage.outputTokens)} />
                <Metric label="Total tokens" value={formatNumber(snapshot.cognixModelUsage.totalTokens)} />
              </div>
              {snapshot.cognixModelUsage.byProvider.length > 0 && (
                <div className={styles.modelRows}>
                  {snapshot.cognixModelUsage.byProvider.map((item) => (
                    <div className={styles.modelRow} key={item.provider}>
                      <span>{item.provider}</span>
                      <span>{formatNumber(item.requests)} requests</span>
                      <span>{formatNumber(item.totalTokens)} tokens</span>
                      <span>{formatNumber(item.inputTokens)} in / {formatNumber(item.outputTokens)} out</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className={styles.accountMessage}>{snapshot?.cognixModelUsage.note ?? "Waiting for the first account check."}</p>
          )}
          <p className={styles.ledgerNote}>{snapshot?.cognixModelUsage.note ?? "A privacy-minimized local ledger will record provider-reported token counts from successful Cognix model calls. Prompts and responses are never stored."}</p>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeading}>
            <div>
              <h2>Connect additional API accounts</h2>
              <p>Store credentials only as Vercel environment variables. Never paste API keys into the dashboard or a chat.</p>
            </div>
            <Icon name="key" size={18} />
          </div>
          <div className={styles.envGrid}>
            <div><strong>OPENAI_ADMIN_KEY</strong><span>OpenAI organization Admin API key · expected prefix sk-admin-</span></div>
            <div><strong>ANTHROPIC_ADMIN_API_KEY</strong><span>Existing Admin key is supported. An unscoped personal or service-account key also works; workspace-scoped keys do not.</span></div>
            <div><strong>CURSOR_ADMIN_API_KEY</strong><span>Cursor Team Admin API key · hourly refresh recommended</span></div>
            <div><strong>XAI_MANAGEMENT_KEY</strong><span>xAI Management API key · read usage permission</span></div>
            <div><strong>XAI_TEAM_ID</strong><span>Team ID associated with the xAI Management API key</span></div>
            <div><strong>Existing Gemini key</strong><span>Automatically reuses GEMINI_API_KEY, GOOGLE_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, GOOGLE_GEMINI_API_KEY, GOOGLE_GENAI_API_KEY, or GENAI_API_KEY. No extra Google Cloud setup.</span></div>
          </div>
          <p className={styles.setupFootnote}>Keep using the existing provider keys already stored in Vercel. Gemini reuses Cognix’s existing Google key variable (no service account, Cloud Monitoring role, or duplicate secret). Anthropic supports an unscoped personal/service-account key or an Admin API key; workspace-scoped keys are not supported. Vercel AI Gateway uses deployment OIDC.</p>
        </section>

        <footer className={styles.footer}>
          <span><b>COGNIX</b> · Account usage workspace</span>
          <span>Provider data is shown only when fetched successfully. Missing, unsupported, and failed sources remain distinct.</span>
        </footer>
      </div>
    </main>
  );
}

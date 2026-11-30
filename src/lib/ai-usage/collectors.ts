import { createSign } from "node:crypto";
import { getVercelOidcToken } from "@vercel/oidc";
import { getCognixModelUsage } from "./ledger";
import type {
  AccountUsageSnapshot,
  AccountUsageSource,
  ModelUsageBreakdown,
  UsageTotals,
} from "./types";

const DAY_MS = 24 * 60 * 60 * 1_000;
const TIMEOUT_MS = 12_000;

type JsonRecord = Record<string, unknown>;

const ZERO_TOTALS: UsageTotals = {
  requests: null,
  billableRequestUnits: null,
  inputTokens: null,
  outputTokens: null,
  totalTokens: null,
  costUsd: null,
  creditBalanceUsd: null,
  tokenPassBalanceUsd: null,
  tokenPassResetsAt: null,
  lifetimeSpendUsd: null,
  includedRequests: null,
  usageBasedRequests: null,
};

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function sumNumbers(values: Array<unknown>): number | null {
  const numbers = values.map(numberOrNull).filter((value): value is number => value !== null);
  return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) : null;
}

function totalRows(
  rows: JsonRecord[],
  valueKeys: string[],
): number | null {
  const found: number[] = [];
  for (const row of rows) {
    for (const key of valueKeys) {
      const value = numberOrNull(row[key]);
      if (value !== null) found.push(value);
    }
  }
  return found.length ? found.reduce((sum, value) => sum + value, 0) : null;
}

function makeSource(input: Partial<AccountUsageSource> & Pick<AccountUsageSource, "id" | "name" | "product" | "accountScope" | "message">): AccountUsageSource {
  return {
    id: input.id,
    name: input.name,
    product: input.product,
    state: input.state ?? "not_configured",
    accountScope: input.accountScope,
    message: input.message,
    lastCheckedAt: input.lastCheckedAt ?? null,
    periodStart: input.periodStart ?? null,
    periodEnd: input.periodEnd ?? null,
    recommendedRefreshSeconds: input.recommendedRefreshSeconds ?? 300,
    totals: input.totals ?? { ...ZERO_TOTALS },
    models: input.models ?? [],
    documentationUrl: input.documentationUrl,
  };
}

async function fetchJson(
  url: string,
  init: RequestInit = {},
): Promise<{ ok: boolean; status: number; data: JsonRecord | null }> {
  try {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    const response = await fetch(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers,
    });
    const data = asRecord(await response.json().catch(() => null));
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

function apiErrorMessage(status: number) {
  if (status === 401 || status === 403) return "The provider rejected this credential or it does not have the required usage-reporting permission.";
  if (status === 429) return "The provider rate-limited this usage check. The previous snapshot is not substituted.";
  if (status === 0) return "The provider usage endpoint could not be reached before the timeout.";
  return "The provider usage endpoint returned an unsuccessful response (HTTP " + status + ").";
}

function periodForDays(days: number) {
  const end = new Date();
  const start = new Date(end.getTime() - days * DAY_MS);
  return { start, end, startUnix: Math.floor(start.getTime() / 1000), endUnix: Math.floor(end.getTime() / 1000) };
}

function parseOpenAiUsage(data: JsonRecord) {
  const buckets = asArray(data.data).map(asRecord).filter((item): item is JsonRecord => Boolean(item));
  const rows = buckets.flatMap((bucket) => asArray(bucket.results).map(asRecord).filter((item): item is JsonRecord => Boolean(item)));
  const inputTokens = totalRows(rows, ["input_tokens", "prompt_tokens"]);
  const outputTokens = totalRows(rows, ["output_tokens", "completion_tokens"]);
  const requests = totalRows(rows, ["num_model_requests", "num_requests"]);
  const models = new Map<string, JsonRecord[]>();

  for (const row of rows) {
    const model = typeof row.model === "string" && row.model ? row.model : "Unattributed model";
    models.set(model, [...(models.get(model) ?? []), row]);
  }

  const breakdown: ModelUsageBreakdown[] = [...models.entries()].map(([model, modelRows]) => {
    const modelInput = totalRows(modelRows, ["input_tokens", "prompt_tokens"]);
    const modelOutput = totalRows(modelRows, ["output_tokens", "completion_tokens"]);
    return {
      model,
      requests: totalRows(modelRows, ["num_model_requests", "num_requests"]),
      inputTokens: modelInput,
      outputTokens: modelOutput,
      costUsd: null,
    };
  });

  return { buckets, rows, inputTokens, outputTokens, requests, models: breakdown };
}

async function collectOpenAi(): Promise<AccountUsageSource> {
  const name = "OpenAI API";
  const key = process.env.OPENAI_ADMIN_KEY?.trim();
  if (key && !key.startsWith("sk-admin-")) {
    return makeSource({
      id: "openai-api",
      name,
      product: "OpenAI API organization usage",
      accountScope: "API organization only",
      state: "error",
      message: "The configured credential is not an OpenAI organization Admin API key. Use a key created under Organization settings → Admin API keys (prefix sk-admin-); a project API key cannot read organization usage reports.",
      lastCheckedAt: new Date().toISOString(),
      documentationUrl: "https://developers.openai.com/api/docs/guides/admin-apis",
    });
  }
  if (!key) {
    return makeSource({
      id: "openai-api",
      name,
      product: "OpenAI API organization usage",
      accountScope: "API organization only — not ChatGPT or Codex subscription allowances",
      message: "Not connected. Add OPENAI_ADMIN_KEY (an OpenAI organization Admin API key) in Vercel. A regular project API key is insufficient.",
      documentationUrl: "https://developers.openai.com/api/docs/guides/admin-apis",
    });
  }

  const period = periodForDays(7);
  const params = new URLSearchParams({
    start_time: String(period.startUnix),
    end_time: String(period.endUnix),
    bucket_width: "1d",
    limit: "31",
  });
  params.append("group_by[]", "model");

  const [usage, costs] = await Promise.all([
    fetchJson("https://api.openai.com/v1/organization/usage/completions?" + params.toString(), {
      headers: { Authorization: "Bearer " + key },
    }),
    fetchJson("https://api.openai.com/v1/organization/costs?" + new URLSearchParams({
      start_time: String(period.startUnix),
      end_time: String(period.endUnix),
      bucket_width: "1d",
      limit: "31",
    }).toString(), {
      headers: { Authorization: "Bearer " + key },
    }),
  ]);

  if (!usage.ok || !usage.data) {
    return makeSource({
      id: "openai-api",
      name,
      product: "OpenAI API organization usage",
      accountScope: "API organization only",
      state: "error",
      message: apiErrorMessage(usage.status),
      lastCheckedAt: new Date().toISOString(),
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      documentationUrl: "https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/completions",
    });
  }

  const parsed = parseOpenAiUsage(usage.data);
  const costBuckets = costs.ok && costs.data ? asArray(costs.data.data) : [];
  const costRows = costBuckets.flatMap((bucket) => {
    const item = asRecord(bucket);
    return asArray(item?.results).map(asRecord).filter((row): row is JsonRecord => Boolean(row));
  });
  const costUsd = sumNumbers(costRows.map((row) => asRecord(row.amount)?.value));
  const statusMessage = costs.ok
    ? "Connected. Organization-level API usage and costs are provider-reported; ChatGPT/Codex plan allowances are a separate subscription surface."
    : "Connected. Usage is provider-reported; the cost endpoint was unavailable and is shown as unavailable.";

  return makeSource({
    id: "openai-api",
    name,
    product: "OpenAI API organization usage",
    state: "connected",
    accountScope: "Organization API usage; does not expose personal ChatGPT/Codex plan quota",
    message: statusMessage,
    lastCheckedAt: new Date().toISOString(),
    periodStart: period.start.toISOString(),
    periodEnd: period.end.toISOString(),
    totals: {
      ...ZERO_TOTALS,
      requests: parsed.requests,
      inputTokens: parsed.inputTokens,
      outputTokens: parsed.outputTokens,
      totalTokens: parsed.inputTokens !== null && parsed.outputTokens !== null ? parsed.inputTokens + parsed.outputTokens : null,
      costUsd,
    },
    models: parsed.models,
    documentationUrl: "https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/completions",
  });
}

function parseAnthropicUsage(data: JsonRecord) {
  const buckets = asArray(data.data).map(asRecord).filter((item): item is JsonRecord => Boolean(item));
  const rows = buckets.flatMap((bucket) => asArray(bucket.results).map(asRecord).filter((item): item is JsonRecord => Boolean(item)));
  let inputTokens = 0;
  let outputTokens = 0;
  let requests = 0;
  let sawInput = false;
  let sawOutput = false;
  let sawRequests = false;
  const models = new Map<string, JsonRecord[]>();

  for (const row of rows) {
    const input = numberOrNull(row.input_tokens)
      ?? (sumNumbers([
        row.uncached_input_tokens,
        row.cache_read_input_tokens,
        row.cache_creation_input_tokens,
      ]) ?? null);
    const output = numberOrNull(row.output_tokens);
    const count = numberOrNull(row.requests) ?? numberOrNull(row.num_requests);

    if (input !== null) { inputTokens += input; sawInput = true; }
    if (output !== null) { outputTokens += output; sawOutput = true; }
    if (count !== null) { requests += count; sawRequests = true; }

    const model = typeof row.model === "string" && row.model ? row.model : "Unattributed model";
    models.set(model, [...(models.get(model) ?? []), row]);
  }

  const breakdown = [...models.entries()].map(([model, modelRows]) => {
    const perInput = modelRows.map((row) => numberOrNull(row.input_tokens) ?? sumNumbers([
      row.uncached_input_tokens,
      row.cache_read_input_tokens,
      row.cache_creation_input_tokens,
    ]) ?? null);
    const perOutput = modelRows.map((row) => numberOrNull(row.output_tokens));
    return {
      model,
      requests: totalRows(modelRows, ["requests", "num_requests"]),
      inputTokens: sumNumbers(perInput),
      outputTokens: sumNumbers(perOutput),
      costUsd: null,
    };
  });

  return {
    inputTokens: sawInput ? inputTokens : null,
    outputTokens: sawOutput ? outputTokens : null,
    requests: sawRequests ? requests : null,
    models: breakdown,
  };
}

async function collectAnthropic(): Promise<AccountUsageSource> {
  const name = "Anthropic API";
  const key = process.env.ANTHROPIC_ADMIN_API_KEY?.trim();
  if (key && !key.startsWith("sk-ant-admin01-")) {
    return makeSource({
      id: "anthropic-api",
      name,
      product: "Claude Platform API usage",
      accountScope: "Claude Console organization only",
      state: "error",
      message: "The Usage & Cost API requires a Claude Console Admin API key beginning sk-ant-admin01-. A service-account key or regular Claude API key is not the documented credential for this reporting endpoint. Replace ANTHROPIC_ADMIN_API_KEY in Vercel.",
      lastCheckedAt: new Date().toISOString(),
      documentationUrl: "https://platform.claude.com/docs/en/manage-claude/admin-api-keys",
    });
  }
  if (!key) {
    return makeSource({
      id: "anthropic-api",
      name,
      product: "Claude Platform API usage",
      accountScope: "Claude Console organization only — not an individual Claude Pro/Max/Ultra plan",
      message: "Not connected. Add ANTHROPIC_ADMIN_API_KEY from a Claude Console organization. Individual consumer Claude subscriptions are not available through this Admin API.",
      documentationUrl: "https://platform.claude.com/docs/en/manage-claude/usage-cost-api",
    });
  }

  const period = periodForDays(7);
  const params = new URLSearchParams({
    starting_at: period.start.toISOString(),
    ending_at: period.end.toISOString(),
    bucket_width: "1d",
    limit: "31",
  });
  params.append("group_by[]", "model");

  const result = await fetchJson("https://api.anthropic.com/v1/organizations/usage_report/messages?" + params.toString(), {
    headers: {
      "x-api-key": key,
      "anthropic-version": "2026-10-21",
    },
  });

  if (!result.ok || !result.data) {
    return makeSource({
      id: "anthropic-api",
      name,
      product: "Claude Platform API usage",
      accountScope: "Claude Console organization only",
      state: "error",
      message: apiErrorMessage(result.status),
      lastCheckedAt: new Date().toISOString(),
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      documentationUrl: "https://platform.claude.com/docs/en/manage-claude/usage-cost-api",
    });
  }

  const parsed = parseAnthropicUsage(result.data);
  const costParams = new URLSearchParams({
    starting_at: period.start.toISOString(),
    ending_at: period.end.toISOString(),
    bucket_width: "1d",
    limit: "31",
  });
  costParams.append("group_by[]", "description");
  const costReport = await fetchJson("https://api.anthropic.com/v1/organizations/cost_report?" + costParams.toString(), {
    headers: {
      "x-api-key": key,
      "anthropic-version": "2026-10-21",
    },
  });
  const costRows = costReport.ok && costReport.data
    ? asArray(costReport.data.data).flatMap((bucket) => {
        const item = asRecord(bucket);
        return asArray(item?.results).map(asRecord).filter((row): row is JsonRecord => Boolean(row));
      })
    : [];
  const costCents = sumNumbers(costRows.map((row) => row.amount));
  const costUsd = costCents === null ? null : costCents / 100;
  const modelCosts = new Map<string, number>();
  for (const costRow of costRows) {
    const model = typeof costRow.model === "string" ? costRow.model : "";
    const amount = numberOrNull(costRow.amount);
    if (model && amount !== null) modelCosts.set(model, (modelCosts.get(model) ?? 0) + amount / 100);
  }
  const models = parsed.models.map((model) => ({
    ...model,
    costUsd: modelCosts.has(model.model) ? modelCosts.get(model.model)! : null,
  }));
  return makeSource({
    id: "anthropic-api",
    name,
    product: "Claude Platform API usage",
    state: "connected",
    accountScope: "Claude Console organization; API metering, not Claude consumer plan limits",
    message: costReport.ok
      ? "Connected. Anthropic reports organization API token usage and USD cost. Consumer Claude plan limits are a separate surface and are not exposed by this API."
      : "Connected. Anthropic usage is reported; the separate cost-report endpoint was unavailable and cost is shown as unavailable. Consumer Claude plan limits remain separate.",
    lastCheckedAt: new Date().toISOString(),
    periodStart: period.start.toISOString(),
    periodEnd: period.end.toISOString(),
    totals: {
      ...ZERO_TOTALS,
      requests: parsed.requests,
      inputTokens: parsed.inputTokens,
      outputTokens: parsed.outputTokens,
      totalTokens: parsed.inputTokens !== null && parsed.outputTokens !== null ? parsed.inputTokens + parsed.outputTokens : null,
      costUsd,
    },
    models,
    documentationUrl: "https://platform.claude.com/docs/en/manage-claude/usage-cost-api",
  });
}

function parseCursorDailyUsage(data: JsonRecord) {
  const rows = asArray(data.data).map(asRecord).filter((item): item is JsonRecord => Boolean(item));
  const requests = (key: string) => sumNumbers(rows.map((row) => row[key]));
  const inputTokens = requests("inputTokens");
  const outputTokens = requests("outputTokens");
  const includedRequests = requests("subscriptionIncludedReqs");
  const usageBasedRequests = requests("usageBasedReqs");
  return {
    rows,
    includedRequests,
    usageBasedRequests,
    inputTokens,
    outputTokens,
    requests: sumNumbers([
      includedRequests,
      usageBasedRequests,
      requests("apiKeyReqs"),
    ]),
  };
}

let cursorUsageCache: { expiresAt: number; source: AccountUsageSource } | null = null;

async function collectCursor(): Promise<AccountUsageSource> {
  const name = "Cursor";
  const key = process.env.CURSOR_ADMIN_API_KEY?.trim();
  if (cursorUsageCache && cursorUsageCache.expiresAt > Date.now()) {
    return {
      ...cursorUsageCache.source,
      message: cursorUsageCache.source.message + " Cached for the provider-recommended one-hour refresh interval.",
    };
  }
  if (!key) {
    return makeSource({
      id: "cursor-team",
      name,
      product: "Cursor Team usage",
      accountScope: "Cursor Team admin API only — not individual Pro/Ultra accounts",
      recommendedRefreshSeconds: 3600,
      message: "Not connected. Add CURSOR_ADMIN_API_KEY from Cursor Team Admin API. The personal subscription dashboard does not provide this team-level endpoint.",
      documentationUrl: "https://prod.cursor.com/docs/account/teams/admin-api",
    });
  }

  const period = periodForDays(7);
  const basic = Buffer.from(key + ":").toString("base64");
  const dailyRows: JsonRecord[] = [];
  let dailyPage = 1;
  let dailyHasMore = true;
  let dailyComplete = true;

  while (dailyHasMore && dailyPage <= 10) {
    const dailyResponse = await fetchJson("https://api.cursor.com/teams/daily-usage-data", {
      method: "POST",
      headers: {
        Authorization: "Basic " + basic,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        startDate: period.start.getTime(),
        endDate: period.end.getTime(),
        page: dailyPage,
        pageSize: 1000,
      }),
    });

    if (!dailyResponse.ok || !dailyResponse.data) {
      dailyComplete = false;
      dailyHasMore = false;
      break;
    }

    dailyRows.push(
      ...asArray(dailyResponse.data.data)
        .map(asRecord)
        .filter((item): item is JsonRecord => Boolean(item)),
    );
    const pagination = asRecord(dailyResponse.data.pagination);
    dailyHasMore = pagination?.hasNextPage === true;
    dailyPage += 1;
  }

  if (!dailyComplete || dailyHasMore) {
    return makeSource({
      id: "cursor-team",
      name,
      product: "Cursor Team usage",
      accountScope: "Cursor Team Admin API",
      state: "error",
      recommendedRefreshSeconds: 3600,
      message: "Cursor daily usage pagination could not be completed. No partial totals are displayed.",
      lastCheckedAt: new Date().toISOString(),
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      documentationUrl: "https://prod.cursor.com/docs/account/teams/admin-api",
    });
  }
  const parsed = parseCursorDailyUsage({ data: dailyRows });
  const eventRows: JsonRecord[] = [];
  let eventFetchSucceeded = true;
  let eventHasMore = true;
  let eventPage = 1;
  const maxEventPages = 10;

  while (eventHasMore && eventPage <= maxEventPages) {
    const eventsResponse = await fetchJson("https://api.cursor.com/teams/filtered-usage-events", {
      method: "POST",
      headers: {
        Authorization: "Basic " + basic,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        startDate: period.start.getTime(),
        endDate: period.end.getTime(),
        page: eventPage,
        pageSize: 1000,
      }),
    });

    if (!eventsResponse.ok || !eventsResponse.data) {
      eventFetchSucceeded = false;
      eventHasMore = false;
      break;
    }

    eventRows.push(
      ...asArray(eventsResponse.data.usageEvents)
        .map(asRecord)
        .filter((item): item is JsonRecord => Boolean(item)),
    );
    const pagination = asRecord(eventsResponse.data.pagination);
    eventHasMore = pagination?.hasNextPage === true;
    eventPage += 1;
  }

  const eventsComplete = eventFetchSucceeded && !eventHasMore;
  const eventTokenRows = eventRows
    .map((row) => asRecord(row.tokenUsage))
    .filter((row): row is JsonRecord => Boolean(row));
  const eventInput = eventsComplete ? totalRows(eventTokenRows, ["inputTokens"]) : null;
  const eventOutput = eventsComplete ? totalRows(eventTokenRows, ["outputTokens"]) : null;
  const chargedCents = eventsComplete ? sumNumbers(eventRows.map((row) => row.chargedCents)) : null;
  const tokenCostCents = eventsComplete ? totalRows(eventTokenRows, ["totalCents"]) : null;
  const billableRequestUnits = eventsComplete ? totalRows(eventRows, ["requestsCosts"]) : null;
  const usageSource: AccountUsageSource = makeSource({
    id: "cursor-team",
    name,
    product: "Cursor Team included and usage-based requests",
    state: "connected",
    accountScope: "Cursor Team — includes subscription-included and usage-based activity",
    recommendedRefreshSeconds: 3600,
    message: eventsComplete
      ? "Connected. Daily request counts are raw usage events; billable request units, charged cost, and tokens come from the paginated hourly events endpoint. This is Team reporting, not a personal Cursor Pro/Ultra quota meter."
      : "Connected to daily Team activity. The hourly event pages were incomplete or unavailable, so event-derived tokens, cost, and billable request units are not reported.",
    lastCheckedAt: new Date().toISOString(),
    periodStart: period.start.toISOString(),
    periodEnd: period.end.toISOString(),
    totals: {
      ...ZERO_TOTALS,
      requests: parsed.requests ?? (eventsComplete ? eventRows.length : null),
      billableRequestUnits,
      inputTokens: eventInput,
      outputTokens: eventOutput,
      totalTokens: eventInput !== null && eventOutput !== null
        ? eventInput + eventOutput
        : null,
      costUsd: chargedCents !== null ? chargedCents / 100 : tokenCostCents !== null ? tokenCostCents / 100 : null,
      includedRequests: parsed.includedRequests,
      usageBasedRequests: parsed.usageBasedRequests,
    },
    documentationUrl: "https://prod.cursor.com/docs/account/teams/admin-api",
  });
  cursorUsageCache = { expiresAt: Date.now() + 60 * 60 * 1000, source: usageSource };
  return usageSource;
}

function parseXaiUsage(data: JsonRecord) {
  const series = asArray(data.timeSeries).map(asRecord).filter((item): item is JsonRecord => Boolean(item));
  let tokenUnits = 0;
  let costUsd = 0;
  let sawTokens = false;
  let sawCost = false;

  for (const entry of series) {
    const group = asArray(entry.group).map((item) => typeof item === "string" ? item.toLowerCase() : "");
    const unitType = group[0] ?? "";
    const points = asArray(entry.dataPoints).map(asRecord).filter((item): item is JsonRecord => Boolean(item));

    for (const point of points) {
      const values = asArray(point.values).map(numberOrNull);
      // The API returns one numeric value per requested measure, in the same
      // order as the request: units, usd, transactions.
      if (unitType.includes("token") && values[0] !== null && values[0] !== undefined) {
        tokenUnits += values[0];
        sawTokens = true;
      }
      if (values[1] !== null && values[1] !== undefined) {
        costUsd += values[1];
        sawCost = true;
      }
    }
  }

  return {
    tokens: sawTokens ? tokenUnits : null,
    costUsd: sawCost ? costUsd : null,
    // Transactions grouped by unit_type may count one multi-unit request more
    // than once. Do not present that as an account-wide unique request count.
    requests: null,
  };
}

async function collectXai(): Promise<AccountUsageSource> {
  const name = "xAI API";
  const key = process.env.XAI_MANAGEMENT_KEY?.trim();
  const teamId = process.env.XAI_TEAM_ID?.trim();
  if (!key || !teamId) {
    return makeSource({
      id: "xai-api",
      name,
      product: "xAI Management API usage",
      accountScope: "xAI API team only — not Grok/X subscription usage",
      message: "Not connected. Add XAI_MANAGEMENT_KEY and XAI_TEAM_ID from xAI Console → Settings → Management Keys. This reports API billing and token usage, not Grok subscription allowance.",
      documentationUrl: "https://docs.x.ai/developers/rest-api-reference/management/billing",
    });
  }

  const period = periodForDays(7);
  const isoUtc = (date: Date) => date.toISOString().slice(0, 16).replace("T", " ");
  const body = {
    analyticsRequest: {
      timeRange: {
        startTime: isoUtc(period.start),
        endTime: isoUtc(period.end),
        timezone: "Etc/GMT",
      },
      timeUnit: "TIME_UNIT_DAY",
      values: [
        { name: "units", aggregation: "AGGREGATION_SUM" },
        { name: "usd", aggregation: "AGGREGATION_SUM" },
      ],
      groupBy: ["unit_type", "description"],
      filters: [],
    },
  };

  const result = await fetchJson("https://management-api.x.ai/v1/billing/teams/" + encodeURIComponent(teamId) + "/usage", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!result.ok || !result.data) {
    return makeSource({
      id: "xai-api",
      name,
      product: "xAI Management API usage",
      accountScope: "xAI API team only",
      state: "error",
      message: apiErrorMessage(result.status),
      lastCheckedAt: new Date().toISOString(),
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      documentationUrl: "https://docs.x.ai/developers/rest-api-reference/management/billing",
    });
  }

  const parsed = parseXaiUsage(result.data);
  return makeSource({
    id: "xai-api",
    name,
    product: "xAI API usage and cost",
    state: "connected",
    accountScope: "xAI API team; not X Premium or consumer Grok quotas",
    message: "Connected. API token and billing usage are provider-reported. Grok/X personal subscription limits are not exposed by this Management API.",
    lastCheckedAt: new Date().toISOString(),
    periodStart: period.start.toISOString(),
    periodEnd: period.end.toISOString(),
    totals: {
      ...ZERO_TOTALS,
      requests: parsed.requests,
      totalTokens: parsed.tokens,
      costUsd: parsed.costUsd,
    },
    documentationUrl: "https://docs.x.ai/developers/rest-api-reference/management/billing",
  });
}

async function collectVercelGateway(): Promise<AccountUsageSource> {
  const name = "Vercel AI Gateway";
  let token = process.env.AI_GATEWAY_API_KEY?.trim() || "";
  if (!token) {
    try {
      token = (await getVercelOidcToken()).trim();
    } catch {
      token = process.env.VERCEL_OIDC_TOKEN?.trim() || "";
    }
  }

  if (!token) {
    return makeSource({
      id: "vercel-ai-gateway",
      name,
      product: "Vercel AI Gateway credits",
      accountScope: "Vercel team balance",
      state: "not_configured",
      message: "Vercel OIDC or AI_GATEWAY_API_KEY is not available in this runtime.",
      documentationUrl: "https://vercel.com/docs/ai-gateway/authentication-and-byok/oidc",
    });
  }

  const result = await fetchJson("https://ai-gateway.vercel.sh/v1/credits", {
    headers: { Authorization: "Bearer " + token },
  });

  if (!result.ok || !result.data) {
    return makeSource({
      id: "vercel-ai-gateway",
      name,
      product: "Vercel AI Gateway credits",
      accountScope: "Vercel team balance",
      state: "error",
      message: apiErrorMessage(result.status),
      lastCheckedAt: new Date().toISOString(),
      documentationUrl: "https://vercel.com/docs/ai-gateway/observability-and-spend/usage",
    });
  }

  const balance = numberOrNull(result.data.balance);
  const lifetimeSpend = numberOrNull(result.data.total_used);
  const tokenPass = asRecord(result.data.token_pass);
  const tokenPassBalance = numberOrNull(tokenPass?.remaining);
  const tokenPassResetsAt = typeof tokenPass?.resets_at === "string" ? tokenPass.resets_at : null;
  return makeSource({
    id: "vercel-ai-gateway",
    name,
    product: "Vercel AI Gateway prepaid credits",
    state: "connected",
    accountScope: "Vercel team AI Gateway balance; not the project's separate monthly spend budget",
    message: "Connected through this Vercel deployment's OIDC identity. Balance and lifetime spend are live Vercel AI Gateway figures. Detailed aggregate request reporting is not available to Hobby projects through the Custom Reporting API.",
    lastCheckedAt: new Date().toISOString(),
    totals: {
      ...ZERO_TOTALS,
      creditBalanceUsd: balance,
      tokenPassBalanceUsd: tokenPassBalance,
      tokenPassResetsAt,
      lifetimeSpendUsd: lifetimeSpend,
    },
    documentationUrl: "https://vercel.com/docs/ai-gateway/observability-and-spend/usage",
  });
}

function base64Url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

async function getGoogleMonitoringAccessToken(serviceAccountJson: string): Promise<string | null> {
  try {
    const account = JSON.parse(serviceAccountJson) as JsonRecord;
    const clientEmail = typeof account.client_email === "string" ? account.client_email : "";
    const privateKey = typeof account.private_key === "string" ? account.private_key : "";
    const tokenUri = typeof account.token_uri === "string" ? account.token_uri : "https://oauth2.googleapis.com/token";

    // Keep the token exchange endpoint fixed to Google's OAuth server.
    if (!clientEmail || !privateKey || tokenUri !== "https://oauth2.googleapis.com/token") return null;

    const now = Math.floor(Date.now() / 1000);
    const unsigned = [
      base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" })),
      base64Url(JSON.stringify({
        iss: clientEmail,
        scope: "https://www.googleapis.com/auth/monitoring.read",
        aud: tokenUri,
        iat: now,
        exp: now + 3_600,
      })),
    ].join(".");
    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    signer.end();
    const assertion = unsigned + "." + signer.sign(privateKey).toString("base64url");

    const response = await fetch(tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const tokenPayload = asRecord(await response.json().catch(() => null));
    return response.ok && typeof tokenPayload?.access_token === "string"
      ? tokenPayload.access_token
      : null;
  } catch {
    return null;
  }
}

async function collectGeminiDeveloperApi(): Promise<AccountUsageSource> {
  const name = "Gemini Developer API";
  const projectId = process.env.GOOGLE_CLOUD_PROJECT_ID?.trim();
  const apiKeyId = process.env.GOOGLE_API_KEY_ID?.trim();
  const serviceAccountJson = process.env.GOOGLE_CLOUD_MONITORING_SERVICE_ACCOUNT_JSON?.trim();

  if (!projectId || !apiKeyId || !serviceAccountJson) {
    return makeSource({
      id: "gemini-developer-api",
      name,
      product: "Google AI Studio / Gemini API request monitoring",
      accountScope: "Gemini Developer API key scoped to one Google Cloud project; not Gemini Advanced subscription usage",
      message: "Not connected. Add GOOGLE_CLOUD_PROJECT_ID, GOOGLE_API_KEY_ID, and GOOGLE_CLOUD_MONITORING_SERVICE_ACCOUNT_JSON. The service account needs Monitoring Viewer access on the project. Use a restricted Gemini API key and its non-secret key ID.",
      documentationUrl: "https://ai.google.dev/gemini-api/docs/monitoring",
    });
  }

  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) || !/^[a-zA-Z0-9_-]{8,128}$/.test(apiKeyId)) {
    return makeSource({
      id: "gemini-developer-api",
      name,
      product: "Google AI Studio / Gemini API request monitoring",
      accountScope: "Gemini Developer API key scoped to one Google Cloud project",
      state: "error",
      message: "Google Cloud project ID or API key ID has an invalid format. Check the non-secret project and key IDs in Google Cloud Console.",
      documentationUrl: "https://ai.google.dev/gemini-api/docs/monitoring",
    });
  }

  const accessToken = await getGoogleMonitoringAccessToken(serviceAccountJson);
  if (!accessToken) {
    return makeSource({
      id: "gemini-developer-api",
      name,
      product: "Google AI Studio / Gemini API request monitoring",
      accountScope: "Gemini Developer API key scoped to one Google Cloud project",
      state: "error",
      message: "Google service-account authentication failed. Confirm the JSON credential is valid and its service account has Monitoring Viewer access. No credential details are logged or returned.",
      lastCheckedAt: new Date().toISOString(),
      documentationUrl: "https://cloud.google.com/monitoring/access-control",
    });
  }

  const period = periodForDays(7);
  const filter = [
    'metric.type = "serviceruntime.googleapis.com/api/request_count"',
    'resource.type = "consumed_api"',
    'resource.labels.project_id = "' + projectId + '"',
    'metric.labels.credential_id = "apikey:' + apiKeyId + '"',
    'metric.labels.service_name = "generativelanguage.googleapis.com"',
  ].join(" AND ");
  const params = new URLSearchParams({
    filter,
    "interval.startTime": period.start.toISOString(),
    "interval.endTime": period.end.toISOString(),
    "aggregation.alignmentPeriod": "86400s",
    "aggregation.perSeriesAligner": "ALIGN_SUM",
    view: "FULL",
    pageSize: "1000",
  });
  const result = await fetchJson(
    "https://monitoring.googleapis.com/v3/projects/" + encodeURIComponent(projectId) + "/timeSeries?" + params.toString(),
    { headers: { Authorization: "Bearer " + accessToken } },
  );

  if (!result.ok || !result.data) {
    return makeSource({
      id: "gemini-developer-api",
      name,
      product: "Google AI Studio / Gemini API request monitoring",
      accountScope: "Gemini Developer API key scoped to one Google Cloud project",
      state: "error",
      message: apiErrorMessage(result.status) + " Confirm Cloud Monitoring API is enabled and the service account has Monitoring Viewer access.",
      lastCheckedAt: new Date().toISOString(),
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      documentationUrl: "https://cloud.google.com/monitoring/api/v3/filters",
    });
  }

  const series = asArray(result.data.timeSeries)
    .map(asRecord)
    .filter((item): item is JsonRecord => Boolean(item));
  const requests = sumNumbers(series.flatMap((item) =>
    asArray(item.points).map((point) => {
      const value = asRecord(asRecord(point)?.value);
      return value?.int64Value ?? value?.doubleValue ?? null;
    })
  )) ?? 0;

  return makeSource({
    id: "gemini-developer-api",
    name,
    product: "Google AI Studio / Gemini API request monitoring",
    state: "connected",
    accountScope: "Project-level request counts filtered to one Gemini API key ID; not a personal Gemini Advanced quota",
    message: "Connected through Google Cloud Monitoring. Requests are actual Cloud Monitoring counts for this Gemini API key over the last 7 days. Token and cost values are not exposed by this metric and remain unavailable. Metrics can lag by several minutes.",
    lastCheckedAt: new Date().toISOString(),
    periodStart: period.start.toISOString(),
    periodEnd: period.end.toISOString(),
    totals: {
      ...ZERO_TOTALS,
      requests,
    },
    recommendedRefreshSeconds: 300,
    documentationUrl: "https://cloud.google.com/blog/topics/developers-practitioners/api-keys-are-open-secrets",
  });
}

function subscriptionSources(cursorConnected: boolean) {
  return [
    {
      id: "claude-subscription",
      name: "Claude Pro / Max / Ultra",
      planType: "Personal subscription",
      state: "not_exposed" as const,
      message: "Anthropic's Usage & Cost Admin API is organization-only and reports Claude Platform API usage, not an individual claude.ai plan allowance. Personal session and weekly limits remain visible in Claude Settings → Usage.",
      usageUrl: "https://claude.ai/settings/usage",
    },
    {
      id: "chatgpt-codex-subscription",
      name: "ChatGPT / Codex",
      planType: "Personal subscription",
      state: "not_exposed" as const,
      message: "The official Admin Usage API reports API organization activity, not a personal ChatGPT/Codex plan's remaining shared allowance. Check Settings → Usage in ChatGPT.",
      usageUrl: "https://chatgpt.com/#settings/usage",
    },
    {
      id: "grok-x-subscription",
      name: "Grok / X Premium",
      planType: "Personal subscription",
      state: "not_exposed" as const,
      message: "The xAI Management API reports xAI API team billing, not the allowance attached to an X/Grok consumer subscription.",
      usageUrl: "https://grok.com/",
    },
    {
      id: "gemini-subscription",
      name: "Gemini Advanced",
      planType: "Personal subscription",
      state: "not_exposed" as const,
      message: "Gemini Developer API usage and Google AI Studio account usage are separate from Google One AI plan allowances. No supported public endpoint exposes an individual's Gemini Advanced remaining allowance.",
      usageUrl: "https://gemini.google.com/",
    },
    {
      id: "cursor-subscription",
      name: "Cursor Pro / Ultra",
      planType: "Personal subscription",
      state: cursorConnected ? "not_exposed" as const : "not_configured" as const,
      message: cursorConnected
        ? "Cursor's Admin API is connected for a Team account, not a personal Pro/Ultra allowance. The Team's included and usage-based request totals appear in API Accounts."
        : "Cursor's public usage Admin API is Team-scoped. Personal Pro/Ultra account quota is not exposed by that interface.",
      usageUrl: "https://cursor.com/dashboard",
    },
    {
      id: "hermes-subscription",
      name: "Hermes",
      planType: "Service not identified",
      state: "not_configured" as const,
      message: "Hermes may refer to different services or model providers. No provider account can be queried until its exact service is identified and a supported usage endpoint is available.",

    },
  ];
}

export async function collectAccountUsage(): Promise<AccountUsageSnapshot> {
  const generatedAt = new Date().toISOString();
  const [vercel, anthropic, openai, cursor, xai, gemini, cognixModelUsage] = await Promise.all([
    collectVercelGateway(),
    collectAnthropic(),
    collectOpenAi(),
    collectCursor(),
    collectXai(),
    collectGeminiDeveloperApi(),
    getCognixModelUsage(7),
  ]);

  const apiAccounts = [vercel, anthropic, openai, xai, cursor, gemini];
  const warnings = apiAccounts
    .filter((item) => item.state === "error")
    .map((item) => item.name + ": " + item.message);

  return {
    generatedAt,
    apiAccounts,
    subscriptions: subscriptionSources(cursor.state === "connected"),
    cognixModelUsage,
    warnings,
  };
}

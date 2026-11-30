import { BlobNotFoundError, get, head, put } from "@vercel/blob";
import { randomUUID } from "node:crypto";

const LEDGER_PATH = "ai-usage/events-v1.json";
const MAX_EVENTS = 1_000;
const RETENTION_MS = 90 * 24 * 60 * 60 * 1_000;

export interface AiUsageEventInput {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  generationId?: string | null;
}

interface StoredAiUsageEvent extends AiUsageEventInput {
  id: string;
  occurredAt: string;
}

interface LedgerDocument {
  version: 1;
  events: StoredAiUsageEvent[];
}

function validCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 100_000_000;
}

function isEvent(value: unknown): value is StoredAiUsageEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string"
    && typeof row.occurredAt === "string"
    && Number.isFinite(Date.parse(row.occurredAt))
    && typeof row.provider === "string"
    && row.provider.length > 0
    && row.provider.length <= 80
    && typeof row.model === "string"
    && row.model.length > 0
    && row.model.length <= 160
    && validCount(row.inputTokens)
    && validCount(row.outputTokens)
    && (row.generationId === null || row.generationId === undefined || (typeof row.generationId === "string" && row.generationId.length <= 160));
}

async function readLedger(includeEtag: boolean): Promise<{ document: LedgerDocument; etag: string | null }> {
  let etag: string | null = null;
  if (includeEtag) {
    try {
      etag = (await head(LEDGER_PATH)).etag;
    } catch (error) {
      if (!(error instanceof BlobNotFoundError)) throw error;
    }
  }

  let result;
  try {
    result = await get(LEDGER_PATH, { access: "private", useCache: false });
  } catch (error) {
    if (error instanceof BlobNotFoundError) return { document: { version: 1, events: [] }, etag };
    throw error;
  }

  if (!result || result.statusCode !== 200 || !result.stream) {
    return { document: { version: 1, events: [] }, etag };
  }

  const parsed = JSON.parse(await new Response(result.stream).text()) as Partial<LedgerDocument>;
  if (parsed.version !== 1 || !Array.isArray(parsed.events)) {
    throw new Error("AI usage ledger schema validation failed.");
  }

  return {
    document: { version: 1, events: parsed.events.filter(isEvent).slice(-MAX_EVENTS) },
    etag,
  };
}

/**
 * Store only model/provider identifiers and provider-reported token counts.
 * Prompts, responses, users, classes, request bodies, API keys, and credentials
 * are intentionally excluded. Ledger failure must never fail a model call.
 */
export async function recordAiUsageEvent(input: AiUsageEventInput): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  if (
    !/^[a-z0-9._-]{1,80}$/i.test(input.provider)
    || !/^[a-z0-9._:-]{1,160}$/i.test(input.model)
    || !validCount(input.inputTokens)
    || !validCount(input.outputTokens)
  ) return;

  const event: StoredAiUsageEvent = {
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    provider: input.provider,
    model: input.model,
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    generationId: input.generationId ?? null,
  };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const current = await readLedger(true);
      const cutoff = Date.now() - RETENTION_MS;
      const recent = current.document.events.filter((item) => Date.parse(item.occurredAt) >= cutoff);
      const next: LedgerDocument = {
        version: 1,
        events: [...recent, event].slice(-MAX_EVENTS),
      };
      await put(LEDGER_PATH, JSON.stringify(next), {
        access: "private",
        contentType: "application/json",
        cacheControlMaxAge: 0,
        ttlDays: 90,
        allowOverwrite: Boolean(current.etag),
        ...(current.etag ? { ifMatch: current.etag } : {}),
      });
      return;
    } catch {
      if (attempt === 4) return;
      await new Promise((resolve) => setTimeout(resolve, 40 * (2 ** attempt)));
    }
  }
}

export async function getCognixModelUsage(days = 7) {
  const now = Date.now();
  const periodStart = new Date(now - Math.max(1, Math.min(days, 90)) * 24 * 60 * 60 * 1_000);
  const periodEnd = new Date(now);

  const empty = {
    available: false,
    periodStart: periodStart.toISOString(),
    periodEnd: periodEnd.toISOString(),
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    byProvider: [] as Array<{ provider: string; requests: number; inputTokens: number; outputTokens: number; totalTokens: number }>,
    note: "Private Cognix model-call ledger is not available. Provider requests made outside Cognix are not included.",
  };

  if (!process.env.BLOB_READ_WRITE_TOKEN) return empty;

  try {
    const { document } = await readLedger(false);
    const events = document.events.filter((event) => {
      const time = Date.parse(event.occurredAt);
      return Number.isFinite(time) && time >= periodStart.getTime() && time <= now;
    });
    const groups = new Map<string, { requests: number; inputTokens: number; outputTokens: number }>();

    for (const event of events) {
      const current = groups.get(event.provider) ?? { requests: 0, inputTokens: 0, outputTokens: 0 };
      current.requests += 1;
      current.inputTokens += event.inputTokens;
      current.outputTokens += event.outputTokens;
      groups.set(event.provider, current);
    }

    const byProvider = [...groups.entries()].map(([provider, item]) => ({
      provider,
      ...item,
      totalTokens: item.inputTokens + item.outputTokens,
    })).sort((a, b) => b.totalTokens - a.totalTokens);

    const inputTokens = events.reduce((sum, event) => sum + event.inputTokens, 0);
    const outputTokens = events.reduce((sum, event) => sum + event.outputTokens, 0);

    return {
      available: true,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      requests: events.length,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      byProvider,
      note: "Provider-reported token counts from successful model calls made through Cognix only. This is not a full provider account total.",
    };
  } catch {
    return { ...empty, note: "The private Cognix model-call ledger could not be read. No estimated values are substituted." };
  }
}

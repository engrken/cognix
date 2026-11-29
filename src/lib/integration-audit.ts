import { BlobNotFoundError, get, head, put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { z } from "zod";

const AUDIT_PATH = "integration-audit/events-v1.json";
const MAX_EVENTS = 500;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
const RETENTION_DAYS = 30;

const appSchema = z.enum(["saga", "clear", "roamph"]);
const taskSchema = z.enum([
  "system-help",
  "teacher-summary",
  "learning-resource",
  "management-assistance",
  "fleet-assistance",
]);
const allowedTasks: Record<z.infer<typeof appSchema>, ReadonlySet<string>> = {
  saga: new Set(["system-help", "teacher-summary", "learning-resource"]),
  clear: new Set(["management-assistance"]),
  roamph: new Set(["fleet-assistance"]),
};
function hasAllowedAppTask(value: { app: z.infer<typeof appSchema>; task: string }) {
  return allowedTasks[value.app].has(value.task);
}

const outcomeSchema = z.enum(["completed", "denied", "failed"]);
const reasonSchema = z.enum([
  "completed",
  "unauthorized",
  "capability_disabled",
  "capability_not_enabled",
  "invalid_input",
  "not_configured",
  "model_unavailable",
  "capability_not_implemented",
]);

const auditInputSchema = z.object({
  app: appSchema,
  task: taskSchema,
  outcome: outcomeSchema,
  reason: reasonSchema,
  durationMs: z.number().int().min(0).max(120_000).nullable(),
}).strict().refine(hasAllowedAppTask);

const storedEventSchema = z.object({
  app: appSchema,
  task: taskSchema,
  outcome: outcomeSchema,
  reason: reasonSchema,
  durationMs: z.number().int().min(0).max(120_000).nullable(),
  id: z.string().uuid(),
  occurredAt: z.string().datetime({ offset: true }),
}).strict().refine(hasAllowedAppTask);

const documentSchema = z.object({
  version: z.literal(1),
  events: z.array(storedEventSchema).max(MAX_EVENTS),
}).strict();

export type IntegrationAuditOutcome = z.infer<typeof outcomeSchema>;
export type IntegrationAuditReason = z.infer<typeof reasonSchema>;
export type IntegrationAuditEvent = z.infer<typeof storedEventSchema>;

type AuditDocument = z.infer<typeof documentSchema>;

function emptyDocument(): AuditDocument {
  return { version: 1, events: [] };
}

/**
 * Builds a deliberately narrow audit row. Unknown properties are never copied:
 * no request IDs, user or tenant identifiers, IP addresses, prompts, answers,
 * model content, credentials, or application payloads can enter the record.
 */
export function buildIntegrationAuditEvent(input: unknown): IntegrationAuditEvent | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const parsed = auditInputSchema.safeParse({
    app: source.app,
    task: source.task,
    outcome: source.outcome,
    reason: source.reason,
    durationMs: source.durationMs ?? null,
  });
  if (!parsed.success) return null;

  return {
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    ...parsed.data,
  };
}

async function readDocument(
  includeWriteEtag = false,
): Promise<{ document: AuditDocument; etag: string | null }> {
  let etag: string | null = null;
  if (includeWriteEtag) {
    try {
      etag = (await head(AUDIT_PATH)).etag;
    } catch (error) {
      if (!(error instanceof BlobNotFoundError)) throw error;
    }
  }

  let result;
  try {
    result = await get(AUDIT_PATH, { access: "private", useCache: false });
  } catch (error) {
    if (error instanceof BlobNotFoundError) {
      return { document: emptyDocument(), etag };
    }
    throw error;
  }

  if (!result || result.statusCode !== 200 || !result.stream) {
    return { document: emptyDocument(), etag };
  }

  const raw = await new Response(result.stream).text();
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    throw new Error("Integration audit store contains invalid JSON.");
  }
  const parsed = documentSchema.safeParse(decoded);
  if (!parsed.success) {
    // Never overwrite an unexpected or malformed store during a read-modify-write.
    throw new Error("Integration audit store failed schema validation.");
  }
  return { document: parsed.data, etag };
}

/**
 * Persistence is explicitly opt-in. Missing configuration is a no-op so the
 * integration API remains functional without creating Blob writes.
 */
export async function recordIntegrationAuditEvent(input: unknown): Promise<boolean> {
  if (process.env.COGNIX_INTEGRATION_AUDIT_ENABLED !== "true") return false;
  if (!process.env.BLOB_READ_WRITE_TOKEN) return false;

  const event = buildIntegrationAuditEvent(input);
  if (!event) return false;

  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const current = await readDocument(true);
      const cutoff = Date.now() - RETENTION_MS;
      const recent = current.document.events
        .filter((item) => Date.parse(item.occurredAt) >= cutoff)
        .slice(-(MAX_EVENTS - 1));
      const next: AuditDocument = {
        version: 1,
        events: [...recent, event].slice(-MAX_EVENTS),
      };

      await put(AUDIT_PATH, JSON.stringify(next), {
        access: "private",
        contentType: "application/json",
        cacheControlMaxAge: 0,
        ttlDays: RETENTION_DAYS,
        allowOverwrite: Boolean(current.etag),
        ...(current.etag ? { ifMatch: current.etag } : {}),
      });
      return true;
    } catch (error) {
      lastError = error;
      if (attempt < 4) {
        await new Promise((resolve) => setTimeout(resolve, 50 * (2 ** attempt)));
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Unable to persist the integration audit event.");
}

export async function getIntegrationAuditHistory(): Promise<{
  enabled: boolean;
  available: boolean;
  events: IntegrationAuditEvent[];
}> {
  if (process.env.COGNIX_INTEGRATION_AUDIT_ENABLED !== "true") {
    return { enabled: false, available: false, events: [] };
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return { enabled: true, available: false, events: [] };
  }

  try {
    const { document } = await readDocument();
    const cutoff = Date.now() - RETENTION_MS;
    return {
      enabled: true,
      available: true,
      events: document.events
        .filter((event) => Date.parse(event.occurredAt) >= cutoff)
        .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)),
    };
  } catch {
    return { enabled: true, available: false, events: [] };
  }
}

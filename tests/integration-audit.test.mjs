import assert from "node:assert/strict";
import test from "node:test";
import {
  buildIntegrationAuditEvent,
  getIntegrationAuditHistory,
  recordIntegrationAuditEvent,
} from "../src/lib/integration-audit.ts";

test("creates an audit row from allowlisted metadata only", () => {
  const event = buildIntegrationAuditEvent({
    app: "saga",
    task: "system-help",
    outcome: "completed",
    reason: "completed",
    durationMs: 248,
    requestId: "teacher-123",
    userId: "user-secret",
    tenantId: "school-secret",
    prompt: "private teacher question",
    answer: "private generated answer",
    input: { grade: "private" },
    authorization: "Bearer secret",
    ip: "203.0.113.10",
  });

  assert.ok(event);
  assert.deepEqual(Object.keys(event).sort(), [
    "app", "durationMs", "id", "occurredAt", "outcome", "reason", "task",
  ].sort());
  assert.equal(event.app, "saga");
  assert.equal(event.task, "system-help");
  assert.equal(event.durationMs, 248);
  assert.equal(event.requestId, undefined);
  assert.equal(event.prompt, undefined);
  assert.equal(event.answer, undefined);
  assert.equal(event.userId, undefined);
  assert.equal(event.tenantId, undefined);
  assert.equal(event.authorization, undefined);
});

test("rejects unknown applications, malformed task names, and unrecognized outcomes", () => {
  assert.equal(buildIntegrationAuditEvent({
    app: "unknown-app", task: "system-help", outcome: "completed", reason: "completed",
  }), null);
  assert.equal(buildIntegrationAuditEvent({
    app: "saga", task: "system-help", outcome: "completed", reason: "completed",
  }), null);
  assert.equal(buildIntegrationAuditEvent({
    app: "saga", task: "system help", outcome: "completed", reason: "completed",
  }), null);
  assert.equal(buildIntegrationAuditEvent({
    app: "clear", task: "system-help", outcome: "completed", reason: "completed",
  }), null);
  assert.equal(buildIntegrationAuditEvent({
    app: "saga", task: "arbitrary-private-marker", outcome: "completed", reason: "completed",
  }), null);
  assert.equal(buildIntegrationAuditEvent({
    app: "saga", task: "system-help", outcome: "approved", reason: "completed",
  }), null);
});

test("rejects invalid durations instead of storing unbounded values", () => {
  assert.equal(buildIntegrationAuditEvent({
    app: "saga", task: "system-help", outcome: "completed", reason: "completed", durationMs: -1,
  }), null);
  assert.equal(buildIntegrationAuditEvent({
    app: "saga", task: "system-help", outcome: "completed", reason: "completed", durationMs: 120_001,
  }), null);
});

test("does not perform storage writes while audit is disabled", async () => {
  const original = process.env.COGNIX_INTEGRATION_AUDIT_ENABLED;
  const originalToken = process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.COGNIX_INTEGRATION_AUDIT_ENABLED;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  try {
    const recorded = await recordIntegrationAuditEvent({
      app: "saga", task: "system-help", outcome: "completed", reason: "completed",
    });
    const history = await getIntegrationAuditHistory();
    assert.equal(recorded, false);
    assert.deepEqual(history, { enabled: false, available: false, events: [] });
  } finally {
    if (original === undefined) delete process.env.COGNIX_INTEGRATION_AUDIT_ENABLED;
    else process.env.COGNIX_INTEGRATION_AUDIT_ENABLED = original;
    if (originalToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = originalToken;
  }
});

# Structured, redacted integration audit

## Purpose

Provide an administrator-only record of capability decisions at the Cognix application API boundary. The audit is deliberately separate from incident payload storage and does not change application authorization or capability policy.

## Stored fields

Each event contains only:

- Event UUID and timestamp
- Application code: saga, clear, or roamph
- Static capability/task code
- Outcome: completed, denied, or failed
- Fixed reason code
- Request duration in milliseconds, when available

The event builder copies only these allowlisted fields. It does not store request IDs, user or tenant identifiers, IP addresses, user-agent strings, prompts, generated answers, model output, credentials, stack traces, business records, or request/response payloads. Invalid or unrecognized metadata is rejected.

## Persistence and cost controls

- Disabled by default. No audit Blob reads or writes occur unless COGNIX_INTEGRATION_AUDIT_ENABLED is exactly true.
- Uses the existing private Vercel Blob token. It provisions no database, branch, bucket, or additional service.
- Maximum 500 event rows, with 30-day event retention and private object access.
- Read-modify-write operations use ETag conditional writes and bounded retries.
- Audit persistence is fail-open for the integration request. A storage failure does not block the application capability; only sanitized metadata is written to the runtime warning log.
- If the setting is disabled or the existing Blob token is missing, recording is a no-op.

## Operations

Authenticated administrators can review the retained metadata at /admin/integration-audit. The page displays a disabled or unavailable state without exposing storage details.

To enable persistence, obtain explicit approval and set COGNIX_INTEGRATION_AUDIT_ENABLED=true in the intended deployment environment. Do not change production environment variables as part of this code change. No production environment setting is modified by this feature branch.

## Validation

The test suite verifies field allowlisting, rejection of malformed metadata, bounded durations, and no-op behavior while the feature is disabled.

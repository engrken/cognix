# COGNIX

**Think. Connect. Execute.**

The governed intelligence and orchestration layer for SAGA, CLEAR Sys, and ROAMPH.

> Centralize intelligence and governance, not private application data.

## Purpose

COGNIX provides a versioned server-to-server API, a default-deny capability registry, controlled model access, system operations monitoring, and future agent orchestration. Each application remains authoritative for its own data, permissions, calculations, and business rules.

## Connected applications

| App | Integration | Capability policy |
|---|---|---|
| SAGA | Server-side adapter | Fixed-topic system-use guidance enabled; lesson-resource generation and teacher-summary reporting disabled |
| CLEAR Sys | Not connected | Planned; model access blocked |
| ROAMPH | Not connected | Planned; model access blocked |

## Architecture and privacy principles

- Versioned application API: `POST /api/v1/agent`.
- Per-application service credentials; service identity never replaces end-user authorization.
- Static capability registry with default-deny execution.
- Applications retain their own users, tenant scope, records, and business rules.
- No direct production database connections from COGNIX.
- No application data is shared by default.
- SAGA's Virtual Assistant provides generic how-to guidance and read-only workspace answers. SAGA performs all authentication, ownership checks, and academic-data queries locally.
- For SAGA system help, COGNIX receives only one fixed, allowlisted help-topic identifier. The teacher's typed question, class context, and academic records are not sent.
- The SAGA system-help model filters out providers that train on prompts. This is not a zero-data-retention guarantee.
- The former lesson-outline, study-guide, and practice-question generation capability is disabled.
- The separate teacher-summary capability remains disabled.
- No autonomous business-record mutations.

## Operations and administration

The protected `/admin` dashboard provides live health checks, persistent availability/incident history, read-only System Operations Agent reports, and the agent registry/policy inventory.

## AI account usage monitoring

The protected `/admin/usage` page separates provider API usage and balances from consumer subscription-plan allowances. It does not infer quota percentages or reset times.

- Vercel AI Gateway credit balance, optional Token Pass remaining credit/reset, and lifetime spend use the deployment OIDC identity (`AI_GATEWAY_API_KEY` is optional for local development).
- Successful model calls made through the COGNIX model adapter are recorded in a private Vercel Blob ledger with provider/model IDs and provider-reported input/output token counts only. Prompts, responses, user data, and credentials are not stored.
- Optional read-only provider integrations use server-only environment variables: `OPENAI_ADMIN_KEY`, `ANTHROPIC_ADMIN_API_KEY`, `CURSOR_ADMIN_API_KEY`, `XAI_MANAGEMENT_KEY`, `XAI_TEAM_ID`, `GOOGLE_CLOUD_PROJECT_ID`, `GOOGLE_API_KEY_ID`, and `GOOGLE_CLOUD_MONITORING_SERVICE_ACCOUNT_JSON`. See `.env.example`.
- OpenAI and Anthropic adapters report API organization usage, not ChatGPT/Codex or personal Claude subscription allowances.
- Cursor's adapter is Team-scoped and reports included/usage-based team requests plus hourly usage events; it is not a personal Cursor Pro/Ultra quota reader.
- xAI's Management API reports xAI API team usage and billing, not Grok/X consumer subscription allowance.
- Gemini Developer API request counts can be read from Google Cloud Monitoring for one API key ID when the project and read-only service-account access are configured. Cloud Monitoring does not provide Gemini token totals or a personal Gemini Advanced quota in this integration.
- Personal ChatGPT/Codex, Claude, Grok/X, and Gemini subscription quotas are marked as not exposed when no supported public individual-account endpoint is available. The dashboard links to each provider's own usage page instead of scraping private web endpoints.
- Gemini Developer API and personal Gemini Advanced usage are not conflated. Google AI Studio/Cloud usage dashboards remain the source of truth until a supported project-level Monitoring connector is configured.

Provider credentials must be added through Vercel Project Settings → Environment Variables, never through browser forms, chat, source control, or public API responses. Add only the provider-issued admin credential with read-only reporting permissions. Deployments never return credential values to the client.

The API usage dashboard refreshes every five minutes. Cursor Team reporting is cached for one hour as recommended by its Admin API documentation. Missing credentials, provider errors, and unsupported subscription surfaces are displayed distinctly; no demo or simulated usage values are included.

## Local development

Requires Node.js 20.9+ and npm.

1. Run `npm install`.
2. Copy `.env.example` to `.env.local`.
3. Configure administrator variables for local admin testing.
4. Run `npm run dev`.
5. Open `http://localhost:3000/api/health`.

## Roadmap

- [x] Repository foundation and architecture boundaries
- [x] Health endpoint and service authentication
- [x] Model adapter and budget configuration
- [x] Versioned v1 agent API
- [x] Privacy-first agent registry and default-deny policy
- [x] SAGA fixed-topic system-help capability with no-prompt-training provider routing
- [x] System Admin monitoring and persistent history
- [ ] CLEAR Sys and ROAMPH capabilities after purpose and privacy review
- [ ] Structured, redacted integration audit
- [ ] Agent orchestration and human approval workflows
- [ ] Expanded integration tests and operational controls

No production application database is provisioned or directly connected to COGNIX.

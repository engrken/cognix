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

The protected `/admin/usage` page separates provider API usage and balances from consumer subscription-plan allowances. It never invents quota percentages, reset times, or totals that the provider does not expose.

- Vercel AI Gateway credit balance, optional Token Pass balance/reset, and lifetime spend use the deployment OIDC identity. No additional Gateway key is required in Vercel.
- Successful model calls made through the COGNIX model adapter are recorded in a private Vercel Blob ledger with provider/model IDs and provider-reported input/output token counts only. Prompts, responses, user data, and credentials are not stored.
- OpenAI uses the organization Usage and Costs APIs. The integration requires an organization Admin API key and reports API organization activity, not ChatGPT/Codex personal subscription limits.
- Anthropic uses the read-only Usage & Cost report APIs. It supports an Admin API key or an unscoped personal/service-account key; workspace-scoped keys are not accepted. These reports inspect existing API activity and do not generate Claude messages. Actual Claude API inference is billed under normal API terms; new Console users may receive test credits, and eligible Max/Ultra/Team plans can link separate API credits. See the [Anthropic API credit eligibility](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers) documentation.
- Cursor reporting remains Team-scoped and reports included/usage-based Team requests plus usage events; it is not a personal Cursor Pro/Ultra quota reader.
- xAI's Management API reports API team usage and billing, not Grok/X consumer subscription allowance.
- Gemini reuses an existing server-side key from `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GOOGLE_GEMINI_API_KEY`, `GOOGLE_GENAI_API_KEY`, or `GENAI_API_KEY`. It verifies access by calling the model-list endpoint only—no prompt is sent and no model tokens are generated. Google does not expose account-wide remaining quota through this endpoint; actual usage and rate limits remain in [Google AI Studio Usage](https://aistudio.google.com/app/usage). No Google Cloud project ID, service account, or Monitoring Viewer role is required.
- Personal ChatGPT/Codex, Claude app, Grok/X, Cursor, and Gemini consumer subscription allowances remain separate. Where no supported public account endpoint exists, the dashboard links to the provider's own usage page rather than scraping private web interfaces.

Provider credentials remain server-only Vercel environment variables. They are never requested in browser forms, chat, source control, or public API responses. The API usage dashboard refreshes every five minutes; Cursor Team reporting is cached for one hour. Missing credentials, provider errors, unsupported subscription surfaces, and verified-key-only connections are displayed distinctly. No simulated usage values are included.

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

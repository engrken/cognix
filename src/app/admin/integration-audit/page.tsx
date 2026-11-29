import { cookies } from "next/headers";
import Link from "next/link";
import { ADMIN_COOKIE, verifyAdminSession } from "@/lib/admin-session";
import { getIntegrationAuditHistory } from "@/lib/integration-audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function localDate(value: string) {
  return new Date(value).toLocaleString("en-PH", { timeZone: "Asia/Manila" });
}

const outcomeColor = {
  completed: "#74dfb0",
  denied: "#f4c66a",
  failed: "#ff8585",
};

export default async function IntegrationAuditPage() {
  const cookieStore = await cookies();
  if (!verifyAdminSession(cookieStore.get(ADMIN_COOKIE)?.value)) {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#080d18", color: "#eef3ff" }}>
        <section style={{ maxWidth: 440, padding: 24, border: "1px solid #26364e", borderRadius: 14, background: "#111b2c" }}>
          <h1>Administrator sign-in required</h1>
          <p style={{ color: "#aab8ce" }}>Integration audit history is restricted to authenticated Cognix administrators.</p>
          <Link href="/admin" style={{ color: "#8fc5ff" }}>Go to System Admin</Link>
        </section>
      </main>
    );
  }

  const history = await getIntegrationAuditHistory();

  return (
    <main style={{ minHeight: "100vh", padding: "32px 20px 64px", background: "#080d18", color: "#eef3ff" }}>
      <div style={{ maxWidth: 1080, margin: "0 auto" }}>
        <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", borderBottom: "1px solid #26364e", paddingBottom: 20 }}>
          <div>
            <Link href="/admin" style={{ color: "#8fc5ff", textDecoration: "none", fontWeight: 800, letterSpacing: ".14em" }}>COGNIX</Link>
            <p style={{ margin: "8px 0 0", color: "#aab8ce" }}>System Admin · <strong>Integration Audit</strong></p>
          </div>
          <Link href="/admin" style={{ color: "#8fc5ff" }}>Back to System Admin</Link>
        </header>

        <section style={{ margin: "28px 0", padding: 22, borderRadius: 14, border: "1px solid #26364e", background: "#111b2c" }}>
          <p style={{ margin: 0, color: "#8fa4c0", fontSize: 12, letterSpacing: ".12em", textTransform: "uppercase" }}>Audit status</p>
          <h1 style={{ margin: "10px 0", fontSize: 28 }}>
            {!history.enabled ? "Disabled by default" : history.available ? "Available" : "Storage unavailable"}
          </h1>
          {!history.enabled ? (
            <p style={{ margin: 0, color: "#aab8ce", lineHeight: 1.6 }}>
              Audit persistence is off to avoid unnecessary storage writes. Enable it only after approval by setting COGNIX_INTEGRATION_AUDIT_ENABLED=true. The existing private Vercel Blob token is required.
            </p>
          ) : !history.available ? (
            <p style={{ margin: 0, color: "#f4c66a", lineHeight: 1.6 }}>
              Audit persistence is enabled but its private storage is unavailable. Integration requests continue; audit failures do not block application capabilities.
            </p>
          ) : (
            <p style={{ margin: 0, color: "#aab8ce" }}>
              {history.events.length} retained event{history.events.length === 1 ? "" : "s"} · 30-day retention · maximum 500 records
            </p>
          )}
        </section>

        <section>
          <h2 style={{ fontSize: 20 }}>Recent integration decisions</h2>
          <p style={{ color: "#8fa4c0", lineHeight: 1.6 }}>
            Records contain only application, capability, outcome, reason code, timestamp, and duration. Prompts, answers, request IDs, identities, IP addresses, credentials, and application payloads are never stored here.
          </p>
          {!history.enabled ? (
            <p style={{ color: "#aab8ce" }}>No audit records are collected while this feature is disabled.</p>
          ) : !history.available ? (
            <p style={{ color: "#aab8ce" }}>Records cannot currently be read from private storage.</p>
          ) : history.events.length === 0 ? (
            <p style={{ color: "#74dfb0" }}>No integration events have been recorded in the retention window.</p>
          ) : (
            <div style={{ overflowX: "auto", border: "1px solid #26364e", borderRadius: 12 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720, background: "#111b2c" }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "#8fa4c0", fontSize: 12 }}>
                    {["Time (Manila)", "Application", "Capability", "Outcome", "Reason", "Duration"].map((label) => (
                      <th key={label} style={{ padding: 12, borderBottom: "1px solid #26364e" }}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {history.events.map((event) => (
                    <tr key={event.id}>
                      <td style={{ padding: 12, borderBottom: "1px solid #1d2a3c", whiteSpace: "nowrap", color: "#b9c7da", fontSize: 13 }}>{localDate(event.occurredAt)}</td>
                      <td style={{ padding: 12, borderBottom: "1px solid #1d2a3c" }}>{event.app.toUpperCase()}</td>
                      <td style={{ padding: 12, borderBottom: "1px solid #1d2a3c" }}>{event.task}</td>
                      <td style={{ padding: 12, borderBottom: "1px solid #1d2a3c", color: outcomeColor[event.outcome], fontWeight: 700 }}>{event.outcome}</td>
                      <td style={{ padding: 12, borderBottom: "1px solid #1d2a3c", color: "#b9c7da" }}>{event.reason}</td>
                      <td style={{ padding: 12, borderBottom: "1px solid #1d2a3c", color: "#b9c7da" }}>{event.durationMs === null ? "—" : event.durationMs + " ms"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, verifyAdminSession } from "@/lib/admin-session";
import UsageDashboard from "./usage-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata = {
  title: "AI Usage & Quotas | COGNIX",
  description: "Protected AI model and agent usage telemetry workspace.",
};

export default async function UsagePage() {
  const cookieStore = await cookies();
  const authenticated = verifyAdminSession(cookieStore.get(ADMIN_COOKIE)?.value);

  if (!authenticated) {
    redirect("/admin");
  }

  return <UsageDashboard />;
}

import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, verifyAdminSession } from "@/lib/admin-session";
import { collectAccountUsage } from "@/lib/ai-usage/collectors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
};

export async function GET(request: NextRequest) {
  if (!verifyAdminSession(request.cookies.get(ADMIN_COOKIE)?.value)) {
    return NextResponse.json({ error: "unauthorized" }, {
      status: 401,
      headers: HEADERS,
    });
  }

  try {
    const snapshot = await collectAccountUsage();
    return NextResponse.json(snapshot, { headers: HEADERS });
  } catch {
    // Do not expose upstream response bodies, provider errors, or credentials.
    return NextResponse.json({
      error: "usage_unavailable",
      message: "The account usage collectors could not complete. No simulated values were substituted.",
    }, {
      status: 502,
      headers: HEADERS,
    });
  }
}

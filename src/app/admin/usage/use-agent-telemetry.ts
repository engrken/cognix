"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AccountUsageSnapshot } from "@/lib/ai-usage/types";

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

export function useAccountTelemetry() {
  const [snapshot, setSnapshot] = useState<AccountUsageSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastRefreshRef = useRef(0);
  const requestRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async (force = false) => {
    if (!force && Date.now() - lastRefreshRef.current < 2_000) return;
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setRefreshing(true);

    try {
      const response = await fetch("/api/admin/usage", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (response.status === 401) {
        setError("Your administrator session is no longer valid. Sign in again.");
        setSnapshot(null);
        return;
      }
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { message?: string } | null;
        throw new Error(body?.message ?? "Account usage could not be refreshed.");
      }
      const next = await response.json() as AccountUsageSnapshot;
      if (!next || !Array.isArray(next.apiAccounts) || !Array.isArray(next.subscriptions)) {
        throw new Error("The account usage endpoint returned an unexpected response.");
      }
      setSnapshot(next);
      setError(null);
      lastRefreshRef.current = Date.now();
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Account usage could not be refreshed.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void refresh(true);
    const intervalId = window.setInterval(() => void refresh(true), REFRESH_INTERVAL_MS);
    return () => {
      window.clearInterval(intervalId);
      requestRef.current?.abort();
    };
  }, [refresh]);

  return {
    snapshot,
    loading,
    refreshing,
    error,
    refresh: () => refresh(true),
  };
}

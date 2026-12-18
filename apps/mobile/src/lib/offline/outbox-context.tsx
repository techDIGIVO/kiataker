/**
 * Outbox provider — owns the pending-report queue and keeps it in sync with the
 * network. It flushes on reconnect and when the app returns to the foreground,
 * exposes the pending items, and offers submit() which sends immediately when
 * online or queues when offline.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../api/client";
import type { ReportIssueInput } from "../api/endpoints";
import { issuesApi } from "../api/endpoints";
import { enqueue, flushOutbox, getOutbox, type OutboxItem } from "./outbox";

interface OutboxValue {
  pending: OutboxItem[];
  online: boolean;
  /** Send now when online; queue when offline. Throws on a client rejection (4xx). */
  submit: (input: ReportIssueInput, propertyLabel: string) => Promise<{ queued: boolean }>;
  flush: () => Promise<void>;
}

const OutboxContext = createContext<OutboxValue | null>(null);

function newKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function OutboxProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [pending, setPending] = useState<OutboxItem[]>([]);
  const [online, setOnline] = useState(true);
  const flushing = useRef(false);

  const refresh = useCallback(async () => {
    setPending(await getOutbox());
  }, []);

  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      const res = await flushOutbox();
      if (res.synced > 0) qc.invalidateQueries({ queryKey: ["me"] });
    } finally {
      flushing.current = false;
      await refresh();
    }
  }, [qc, refresh]);

  useEffect(() => {
    refresh();
    flush();
    const unsub = NetInfo.addEventListener((state) => {
      const isOnline = state.isConnected !== false;
      setOnline(isOnline);
      if (isOnline) flush();
    });
    const appSub = AppState.addEventListener("change", (s) => {
      if (s === "active") flush();
    });
    return () => {
      unsub();
      appSub.remove();
    };
  }, [flush, refresh]);

  const submit = useCallback<OutboxValue["submit"]>(
    async (input, propertyLabel) => {
      const id = newKey();
      try {
        await issuesApi.report(input, id);
        qc.invalidateQueries({ queryKey: ["me"] });
        return { queued: false };
      } catch (e) {
        const transient = !(e instanceof ApiError) || e.isOffline || e.status >= 500;
        if (transient) {
          await enqueue({ id, createdAt: Date.now(), input, propertyLabel });
          await refresh();
          return { queued: true };
        }
        throw e;
      }
    },
    [qc, refresh],
  );

  const value = useMemo<OutboxValue>(() => ({ pending, online, submit, flush }), [pending, online, submit, flush]);
  return <OutboxContext.Provider value={value}>{children}</OutboxContext.Provider>;
}

export function useOutbox(): OutboxValue {
  const ctx = useContext(OutboxContext);
  if (!ctx) throw new Error("useOutbox must be used within OutboxProvider");
  return ctx;
}

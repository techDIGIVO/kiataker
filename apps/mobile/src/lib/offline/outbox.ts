/**
 * Offline outbox. A maintenance report captured without a connection is stored
 * locally and synced when the device is back online. Each item carries a stable
 * idempotency key, so a report that syncs more than once never doubles on the
 * server (the API dedupes by Idempotency-Key).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { issuesApi, type ReportIssueInput } from "../api/endpoints";
import { ApiError } from "../api/client";

const KEY = "kt_outbox_v1";

export interface OutboxItem {
  id: string; // stable idempotency key
  createdAt: number;
  input: ReportIssueInput;
  propertyLabel: string;
}

async function read(): Promise<OutboxItem[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as OutboxItem[]) : [];
  } catch {
    return [];
  }
}

async function write(items: OutboxItem[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* ignore */
  }
}

export async function getOutbox(): Promise<OutboxItem[]> {
  return read();
}

export async function enqueue(item: OutboxItem): Promise<void> {
  const items = await read();
  items.push(item);
  await write(items);
}

/**
 * Try to send everything queued; remove each on success. A transient failure
 * (offline / 5xx) is kept for the next sync; a client rejection (4xx, e.g. out of
 * scope) is dropped so it can't loop forever.
 */
export async function flushOutbox(): Promise<{ synced: number; remaining: number }> {
  const items = await read();
  if (items.length === 0) return { synced: 0, remaining: 0 };
  let synced = 0;
  const kept: OutboxItem[] = [];
  for (const it of items) {
    try {
      await issuesApi.report(it.input, it.id);
      synced++;
    } catch (e) {
      // Keep on offline, 5xx, or 401 (resolves after sign-in); drop a real 4xx rejection.
      const transient = !(e instanceof ApiError) || e.isOffline || e.status >= 500 || e.status === 401;
      if (transient) kept.push(it);
    }
  }
  await write(kept);
  return { synced, remaining: kept.length };
}

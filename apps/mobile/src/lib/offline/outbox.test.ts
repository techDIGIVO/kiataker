import AsyncStorage from "@react-native-async-storage/async-storage";
import { ApiError } from "../api/client";
import { enqueue, flushOutbox, getOutbox, type OutboxItem } from "./outbox";

// Mock the API surface the outbox flushes through. (jest.mock is hoisted, so the
// factory may only reference variables prefixed `mock`.)
const mockReport = jest.fn();
jest.mock("../api/endpoints", () => ({
  issuesApi: { report: (...args: unknown[]) => mockReport(...args) },
}));

const item = (over: Partial<OutboxItem> = {}): OutboxItem => ({
  id: "key-1",
  createdAt: Date.now(),
  input: { propertyId: "p1", category: "Plumbing", description: "leak", urgency: "NORMAL" },
  propertyLabel: "12 Offline Way",
  ...over,
});

beforeEach(async () => {
  await AsyncStorage.clear();
  mockReport.mockReset();
});

describe("offline outbox", () => {
  it("persists an enqueued item", async () => {
    await enqueue(item());
    const out = await getOutbox();
    expect(out).toHaveLength(1);
    expect(out[0]?.id).toBe("key-1");
  });

  it("sends each queued item with its own idempotency key and clears on success", async () => {
    mockReport.mockResolvedValue({ id: "issue-x" });
    await enqueue(item({ id: "key-1" }));
    await enqueue(item({ id: "key-2" }));

    const res = await flushOutbox();

    expect(res).toEqual({ synced: 2, remaining: 0 });
    expect(mockReport).toHaveBeenCalledTimes(2);
    // The stable key is passed as the 2nd arg so a re-sync never doubles server-side.
    expect(mockReport).toHaveBeenNthCalledWith(1, expect.objectContaining({ propertyId: "p1" }), "key-1");
    expect(mockReport).toHaveBeenNthCalledWith(2, expect.any(Object), "key-2");
    expect(await getOutbox()).toHaveLength(0);
  });

  it("keeps items on a transient failure (offline / 5xx / 401) for the next sync", async () => {
    mockReport.mockRejectedValueOnce(new ApiError(0, "OFFLINE", "offline")); // isOffline
    await enqueue(item({ id: "key-1" }));

    const res = await flushOutbox();

    expect(res).toEqual({ synced: 0, remaining: 1 });
    expect(await getOutbox()).toHaveLength(1);
  });

  it("keeps on 5xx and 401, drops on a real 4xx rejection", async () => {
    mockReport
      .mockRejectedValueOnce(new ApiError(503, "UNAVAILABLE", "try later")) // keep
      .mockRejectedValueOnce(new ApiError(401, "UNAUTHENTICATED", "signed out")) // keep
      .mockRejectedValueOnce(new ApiError(422, "OUT_OF_SCOPE", "not your property")); // drop
    await enqueue(item({ id: "k-5xx" }));
    await enqueue(item({ id: "k-401" }));
    await enqueue(item({ id: "k-4xx" }));

    const res = await flushOutbox();

    expect(res.synced).toBe(0);
    expect(res.remaining).toBe(2); // the 4xx item is dropped, not looped forever
    const ids = (await getOutbox()).map((i) => i.id).sort();
    expect(ids).toEqual(["k-401", "k-5xx"]);
  });

  it("returns zero when the queue is empty and makes no network call", async () => {
    const res = await flushOutbox();
    expect(res).toEqual({ synced: 0, remaining: 0 });
    expect(mockReport).not.toHaveBeenCalled();
  });
});

import { api, ApiError, request, setForcedSignOutHandler } from "./client";

// Control token state + sign-out side effects without the keychain. (jest.mock is
// hoisted, so the factory may only reference variables prefixed `mock`.)
const mockLoadTokens = jest.fn();
const mockSaveTokens = jest.fn();
const mockClearTokens = jest.fn();
jest.mock("../auth/token-storage", () => ({
  loadTokens: (...a: unknown[]) => mockLoadTokens(...a),
  saveTokens: (...a: unknown[]) => mockSaveTokens(...a),
  clearTokens: (...a: unknown[]) => mockClearTokens(...a),
}));

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  } as unknown as Response;
}

const fetchMock = jest.fn();
beforeEach(() => {
  (global as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  fetchMock.mockReset();
  mockLoadTokens.mockReset().mockResolvedValue({ accessToken: "acc", refreshToken: "ref" });
  mockSaveTokens.mockReset();
  mockClearTokens.mockReset();
  setForcedSignOutHandler(null);
});

describe("api client", () => {
  it("attaches the bearer token and parses a JSON response", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { hello: "world" }));
    const out = await api.get<{ hello: string }>("/thing");
    expect(out).toEqual({ hello: "world" });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.authorization).toBe("Bearer acc");
  });

  it("forwards an idempotency-key header on writes", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { id: "i1" }));
    await api.post("/issues", { x: 1 }, { idempotencyKey: "key-abc" });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["idempotency-key"]).toBe("key-abc");
  });

  it("refreshes once on 401 then retries the original request", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { code: "UNAUTHENTICATED" })) // original
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: "acc2" })) // refresh
      .mockResolvedValueOnce(jsonResponse(200, { ok: true })); // retry
    const out = await api.get<{ ok: boolean }>("/secure");
    expect(out).toEqual({ ok: true });
    expect(mockSaveTokens).toHaveBeenCalledWith({ accessToken: "acc2", refreshToken: "ref" });
    // retry carried the rotated token
    const retryInit = fetchMock.mock.calls[2][1];
    expect(retryInit.headers.authorization).toBe("Bearer acc2");
  });

  it("signs out when the refresh fails", async () => {
    const onSignOut = jest.fn();
    setForcedSignOutHandler(onSignOut);
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { code: "UNAUTHENTICATED" })) // original
      .mockResolvedValueOnce(jsonResponse(401, {})); // refresh fails
    await expect(api.get("/secure")).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(mockClearTokens).toHaveBeenCalled();
    expect(onSignOut).toHaveBeenCalled();
  });

  it("maps a network throw to an offline ApiError", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    const err = (await api.get("/thing").catch((e) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.isOffline).toBe(true);
    expect(err.status).toBe(0);
  });

  it("surfaces the server's code and message on an error response", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(422, { code: "ACCURACY_REQUIRED", message: "Tick the box." }));
    const err = (await request("/issues", { method: "POST", body: {} }).catch((e) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("ACCURACY_REQUIRED");
    expect(err.message).toBe("Tick the box.");
  });

  it("returns undefined for a 204 No Content", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(204, undefined));
    await expect(api.del("/push-devices/x")).resolves.toBeUndefined();
  });
});

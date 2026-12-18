import { describe, it, expect } from "vitest";
import { CryptoService } from "./crypto.service.js";

// Pure-logic unit test: the service is constructed directly, no Nest container needed.
describe("CryptoService", () => {
  const crypto = new CryptoService();

  it("hashes a password with Argon2id and verifies it", async () => {
    const hash = await crypto.hashPassword("kiataker-dev");
    expect(hash.startsWith("$argon2")).toBe(true);
    expect(await crypto.verifyPassword("kiataker-dev", hash)).toBe(true);
    expect(await crypto.verifyPassword("wrong", hash)).toBe(false);
    expect(crypto.needsRehash(hash)).toBe(false);
  });

  it("still verifies a legacy scrypt hash and flags it for rehash", async () => {
    // Format matches the seed: scrypt:<saltHex>:<hashHex>.
    const { scryptSync, randomBytes } = await import("node:crypto");
    const salt = randomBytes(16);
    const legacy = `scrypt:${salt.toString("hex")}:${scryptSync("legacy-pw", salt, 64).toString("hex")}`;
    expect(await crypto.verifyPassword("legacy-pw", legacy)).toBe(true);
    expect(await crypto.verifyPassword("nope", legacy)).toBe(false);
    expect(crypto.needsRehash(legacy)).toBe(true);
  });

  it("encrypts and decrypts a value round-trip", () => {
    const blob = crypto.encrypt("+2348030000001");
    expect(blob).not.toContain("+234");
    expect(crypto.decrypt(blob)).toBe("+2348030000001");
  });

  it("produces a stable lookup hash", () => {
    expect(crypto.valueHash(" Test@Example.com ")).toBe(crypto.valueHash("test@example.com"));
  });
});

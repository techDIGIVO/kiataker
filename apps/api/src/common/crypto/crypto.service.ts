import { Injectable } from "@nestjs/common";
import { scryptSync, randomBytes, randomInt, timingSafeEqual, createHash, createCipheriv, createDecipheriv } from "node:crypto";
import { hash as argon2Hash, verify as argon2Verify } from "@node-rs/argon2";

/**
 * Crypto helpers (§34, §28). Phone numbers and emails are stored encrypted with a
 * separate deterministic hash for lookup. No raw identity in logs.
 */
@Injectable()
export class CryptoService {
  private readonly key = scryptSync(process.env.JWT_ACCESS_SECRET ?? "dev", "kiataker-enc", 32);

  /** Hash a password with Argon2id (SI-APP-02). The library defaults to the id variant. */
  async hashPassword(pw: string): Promise<string> {
    return argon2Hash(pw);
  }

  /**
   * Verify a password against a stored hash. Argon2id hashes (`$argon2…`) are the
   * current scheme; legacy `scrypt:<salt>:<hash>` hashes (the seed and any
   * pre-Argon2id account) are still accepted so no one is locked out, and
   * `needsRehash` flags them for upgrade on next successful sign-in.
   */
  async verifyPassword(pw: string, stored: string): Promise<boolean> {
    if (stored.startsWith("$argon2")) {
      try {
        return await argon2Verify(stored, pw);
      } catch {
        return false;
      }
    }
    const [scheme, saltHex, hashHex] = stored.split(":");
    if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(hashHex, "hex");
    const actual = scryptSync(pw, salt, expected.length);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  /** A legacy (non-Argon2id) hash should be upgraded to Argon2id on next successful use. */
  needsRehash(stored: string): boolean {
    return !stored.startsWith("$argon2");
  }

  /** Deterministic hash for lookup (e.g. a contact value). Not reversible. */
  valueHash(value: string): string {
    return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
  }

  /** Reversible encryption at rest for personal data. */
  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
  }
  decrypt(blob: string): string {
    const [ivHex, tagHex, dataHex] = blob.split(":");
    if (!ivHex || !tagHex || !dataHex) return "";
    const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
  }

  /** One-time verification code from a cryptographically secure source. */
  randomCode(digits = 6): string {
    return randomInt(0, 10 ** digits).toString().padStart(digits, "0");
  }

  /** A high-entropy opaque token (hex) for one-shot links. */
  randomToken(bytes = 32): string {
    return randomBytes(bytes).toString("hex");
  }

  /**
   * A password reset code a person can type from an email: 10 characters from an alphabet with no
   * look-alikes (about 50 bits), shown as two groups of five. Case, spaces and dashes are ignored.
   */
  resetCode(): string {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const chars = Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join("");
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  }
}

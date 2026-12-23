import { HttpException } from "@nestjs/common";

/**
 * Fixed one-minute windows per key, for the chat endpoints (instead of the global limiter): each
 * message can cost an LLM call. In memory, per API instance.
 */
export class ChatRateLimit {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  check(key: string, max: number): void {
    const now = Date.now();
    const hit = this.hits.get(key);
    if (!hit || hit.resetAt < now) {
      this.hits.set(key, { count: 1, resetAt: now + 60_000 });
      if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.resetAt < now) this.hits.delete(k);
      return;
    }
    if (++hit.count > max) throw new HttpException({ code: "RATE_LIMITED", message: "You're sending messages quickly. Please wait a moment." }, 429);
  }
}

import { Body, Controller, Get, HttpException, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { ConversationService } from "./conversation.service.js";
import { AgentService } from "./agent.service.js";
import { REALTY_MANDATE, TERMS_OF_USE } from "@kiataker/contracts";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { Public } from "../../common/auth/public.decorator.js";
import { Conflict } from "../../common/errors/domain-errors.js";

const SESSION_ID = /^[a-f0-9]{32}$/;
const LINK_CODE = /^[A-Z0-9]{6}$/;
const MAX_TEXT = 1000;
// The onboarding script is mostly taps, so a quick landlord sends more messages than a typist.
const PER_SESSION_PER_MINUTE = 30;
// A whole venue on one WiFi, or a mobile network's shared address, is one IP: keep this high.
const PER_IP_PER_MINUTE = 1200;

/**
 * The chat on the website (kiataker.ng). Same conversation engine and agent as WhatsApp, but the
 * identity is a random session id the browser keeps, not a phone number: a visitor can only ever
 * reach the conversation (and the landlord record) their own browser started. Unlike the
 * DEV_TOOLS simulator, it never lets a caller act as someone else's number.
 */
@Public()
@Controller("chat/web")
export class WebChatController {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly conversation: ConversationService,
    private readonly agent: AgentService,
    private readonly prisma: PrismaService,
  ) {}

  @Post("message")
  async message(@Req() req: Request, @Body() body: { sessionId?: string; text?: string; replyId?: string; via?: string }) {
    const sessionId = this.sessionId(body?.sessionId);
    this.limit(`ip:${req.ip ?? "unknown"}`, PER_IP_PER_MINUTE);
    this.limit(`session:${sessionId}`, PER_SESSION_PER_MINUTE);
    const text = typeof body?.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : undefined;
    const replyId = typeof body?.replyId === "string" ? body.replyId.slice(0, 200) : undefined;
    if (!text && !replyId) throw new Conflict("A message needs some text");
    // The field link the visitor arrived by (kiataker.ng/?via=CODE): where the team met them.
    const via = typeof body?.via === "string" ? body.via.toUpperCase() : "";
    if (LINK_CODE.test(via)) await this.agent.tagAcquisition("web", `web:${sessionId}`, via);
    const device = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined;
    return this.conversation.handle(`web:${sessionId}`, { text, replyId }, { ip: req.ip, device });
  }

  /** The conversation so far, so a reload (or the floating chat) picks up where it left off. */
  @Get("thread/:sessionId")
  async thread(@Param("sessionId") raw: string) {
    const sessionId = this.sessionId(raw);
    const msgs = await this.prisma.messageLog.findMany({ where: { channel: "web", address: `web:${sessionId}` }, orderBy: { at: "asc" }, take: 200 });
    return msgs.map((m) => ({ direction: m.direction, body: m.body, at: m.at.toISOString(), ...(m.payload ? { message: m.payload } : {}) }));
  }

  /** The full text of a document the chat asks the landlord to accept (the card loads it when opened). */
  @Get("document/:kind")
  document(@Param("kind") kind: string) {
    const doc = kind === "TERMS_OF_USE" ? TERMS_OF_USE : kind === "MANDATE" ? REALTY_MANDATE : null;
    if (!doc) throw new Conflict("Unknown document");
    return { title: doc.title, version: doc.version, company: doc.company, preamble: doc.preamble, sections: doc.sections };
  }

  private sessionId(raw: unknown): string {
    const id = typeof raw === "string" ? raw.toLowerCase() : "";
    if (!SESSION_ID.test(id)) throw new Conflict("Invalid chat session");
    return id;
  }

  /** Fixed one-minute windows per session and per IP (instead of the global limiter): each message can cost an LLM call. */
  private limit(key: string, max: number) {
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

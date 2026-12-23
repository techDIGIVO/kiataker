import { randomBytes } from "node:crypto";
import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import type { MessageLog } from "@kiataker/db";
import { ConversationService } from "./conversation.service.js";
import { AgentService } from "./agent.service.js";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { Public } from "../../common/auth/public.decorator.js";
import { CurrentUser, type RequestUser } from "../../common/auth/current-user.decorator.js";
import { Conflict, Forbidden } from "../../common/errors/domain-errors.js";
import { ChatRateLimit } from "./chat-limit.js";

const SESSION_ID = /^[a-f0-9]{32}$/;
const MAX_TEXT = 1000;
const THREAD_MESSAGES = 200;
// The onboarding script is mostly taps, so a quick landlord sends more messages than a typist.
const PER_PERSON_PER_MINUTE = 30;
// A mobile network's shared address is one IP for many phones: keep this high.
const PER_IP_PER_MINUTE = 1200;
const GUEST_STARTS_PER_IP_PER_MINUTE = 20;

/**
 * Kiana in the Kiataker app: the same conversation engine and agent as WhatsApp and the website.
 * Signed in, the landlord's login is the identity ("app:u:<participant id>"), and the thread is
 * their whole conversation with Kiana, on WhatsApp, the website and the app. Before sign-in it
 * works like the website chat, on a random session id ("app:g:<session id>"), so someone with no
 * account can set one up in the app.
 */
@Controller()
export class AppChatController {
  private readonly limits = new ChatRateLimit();

  constructor(
    private readonly conversation: ConversationService,
    private readonly agent: AgentService,
    private readonly prisma: PrismaService,
  ) {}

  @Post("me/chat/message")
  async message(@CurrentUser() user: RequestUser, @Req() req: Request, @Body() body: { text?: string; replyId?: string }) {
    const participantId = this.landlord(user);
    this.limits.check(`ip:${req.ip ?? "unknown"}`, PER_IP_PER_MINUTE);
    this.limits.check(`app:${participantId}`, PER_PERSON_PER_MINUTE);
    const input = this.input(body);
    const address = `app:u:${participantId}`;
    // The conversation is the signed-in landlord's from the first message, so Kiana knows who they are.
    await this.prisma.conversationSession.upsert({
      where: { channel_address: { channel: "app", address } },
      update: { participantId },
      create: { channel: "app", address, participantId },
    });
    return this.conversation.handle(address, input, this.meta(req));
  }

  /** Everything the landlord and Kiana have said, on every channel, oldest first. */
  @Get("me/chat/thread")
  async thread(@CurrentUser() user: RequestUser) {
    const participantId = this.landlord(user);
    const address = `app:u:${participantId}`;
    const threads = await this.agent.conversations(participantId, { channel: "app", address });
    const msgs = await this.prisma.messageLog.findMany({ where: { OR: threads }, orderBy: { at: "desc" }, take: THREAD_MESSAGES });
    return msgs.reverse().map((m) => this.row(m, address));
  }

  /** A new chat before sign-in. The server picks the id, so it is properly random on every phone. */
  @Public()
  @Post("chat/app/guest")
  start(@Req() req: Request) {
    this.limits.check(`start:${req.ip ?? "unknown"}`, GUEST_STARTS_PER_IP_PER_MINUTE);
    return { sessionId: randomBytes(16).toString("hex") };
  }

  @Public()
  @Post("chat/app/guest/message")
  async guestMessage(@Req() req: Request, @Body() body: { sessionId?: string; text?: string; replyId?: string }) {
    const sessionId = this.sessionId(body?.sessionId);
    this.limits.check(`ip:${req.ip ?? "unknown"}`, PER_IP_PER_MINUTE);
    this.limits.check(`guest:${sessionId}`, PER_PERSON_PER_MINUTE);
    return this.conversation.handle(`app:g:${sessionId}`, this.input(body), this.meta(req));
  }

  @Public()
  @Get("chat/app/guest/thread/:sessionId")
  async guestThread(@Param("sessionId") raw: string) {
    const address = `app:g:${this.sessionId(raw)}`;
    const msgs = await this.prisma.messageLog.findMany({ where: { channel: "app", address }, orderBy: { at: "desc" }, take: THREAD_MESSAGES });
    return msgs.reverse().map((m) => this.row(m, address));
  }

  /** `here`: said in this chat, so its options can still be tapped; anything else is history. */
  private row(m: MessageLog, address: string) {
    return { direction: m.direction, body: m.body, at: m.at.toISOString(), channel: m.channel, here: m.address === address, ...(m.payload ? { message: m.payload } : {}) };
  }

  private landlord(user: RequestUser): string {
    if (user.kind !== "LANDLORD") throw new Forbidden("Chat with Kiana is for landlord accounts");
    return user.sub;
  }

  private input(body: { text?: string; replyId?: string } | undefined): { text?: string; replyId?: string } {
    const text = typeof body?.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : undefined;
    const replyId = typeof body?.replyId === "string" ? body.replyId.slice(0, 200) : undefined;
    if (!text && !replyId) throw new Conflict("A message needs some text");
    return { text, replyId };
  }

  private meta(req: Request) {
    return { ip: req.ip, device: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined };
  }

  private sessionId(raw: unknown): string {
    const id = typeof raw === "string" ? raw.toLowerCase() : "";
    if (!SESSION_ID.test(id)) throw new Conflict("Invalid chat session");
    return id;
  }
}

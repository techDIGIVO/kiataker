import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request } from "express";
import { AppChatController } from "./app-chat.controller.js";
import { channelOf } from "./conversation.service.js";
import type { RequestUser } from "../../common/auth/current-user.decorator.js";

const landlord = { sub: "0193f0aa-1111-7000-8000-000000000001", kind: "LANDLORD" } as RequestUser;
const req = { ip: "10.0.0.1", headers: { "user-agent": "Kiataker/1.0" } } as unknown as Request;

function setup() {
  const conversation = { handle: vi.fn().mockResolvedValue({ messages: [{ type: "text", text: "Hello" }] }) };
  const agent = { conversations: vi.fn() };
  const prisma = { conversationSession: { upsert: vi.fn() }, messageLog: { findMany: vi.fn() } };
  const controller = new AppChatController(conversation as never, agent as never, prisma as never);
  return { controller, conversation, agent, prisma };
}

describe("AppChatController", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it("gives a signed-in landlord's first message their own account, so Kiana knows who they are", async () => {
    await t.controller.message(landlord, req, { text: "  Hi Kiana  " });
    const address = `app:u:${landlord.sub}`;
    expect(t.prisma.conversationSession.upsert).toHaveBeenCalledWith({
      where: { channel_address: { channel: "app", address } },
      update: { participantId: landlord.sub },
      create: { channel: "app", address, participantId: landlord.sub },
    });
    expect(t.conversation.handle).toHaveBeenCalledWith(address, { text: "Hi Kiana", replyId: undefined }, { ip: "10.0.0.1", device: "Kiataker/1.0" });
  });

  it("is for landlord accounts only", async () => {
    await expect(t.controller.message({ ...landlord, kind: "STAFF" } as RequestUser, req, { text: "Hi" })).rejects.toThrow("landlord accounts");
    expect(t.conversation.handle).not.toHaveBeenCalled();
  });

  it("shows the whole conversation across channels, and only this chat's options stay tappable", async () => {
    const address = `app:u:${landlord.sub}`;
    t.agent.conversations.mockResolvedValue([{ channel: "app", address }, { channel: "whatsapp", address: "2348030000002" }]);
    // Newest first from the database.
    t.prisma.messageLog.findMany.mockResolvedValue([
      { channel: "app", address, direction: "out", body: "Which property?", at: new Date("2026-12-23T10:02:00Z"), payload: { type: "list", text: "Which property?", button: "Choose one", items: [] } },
      { channel: "whatsapp", address: "2348030000002", direction: "in", body: "Hello", at: new Date("2026-12-22T09:00:00Z"), payload: null },
    ]);
    const rows = await t.controller.thread(landlord);
    expect(t.agent.conversations).toHaveBeenCalledWith(landlord.sub, { channel: "app", address });
    expect(t.prisma.messageLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [{ channel: "app", address }, { channel: "whatsapp", address: "2348030000002" }] } }));
    expect(rows.map((r) => [r.channel, r.here, r.body])).toEqual([
      ["whatsapp", false, "Hello"],
      ["app", true, "Which property?"],
    ]);
    expect(rows[1]).toHaveProperty("message.type", "list");
    expect(rows[0]).not.toHaveProperty("message");
  });

  it("starts a chat before sign-in on a random id and keeps it apart from signed-in chats", async () => {
    const { sessionId } = t.controller.start(req);
    expect(sessionId).toMatch(/^[a-f0-9]{32}$/);
    await t.controller.guestMessage(req, { sessionId, text: "I want to add my property" });
    expect(t.conversation.handle).toHaveBeenCalledWith(`app:g:${sessionId}`, expect.anything(), expect.anything());
    expect(t.prisma.conversationSession.upsert).not.toHaveBeenCalled();
  });

  it("refuses a made-up session id before sign-in", async () => {
    await expect(t.controller.guestMessage(req, { sessionId: `x:u:${landlord.sub}`, text: "Hi" })).rejects.toThrow("Invalid chat session");
    await expect(t.controller.guestThread("not-a-session")).rejects.toThrow("Invalid chat session");
  });

  it("needs some text or a tapped option", async () => {
    await expect(t.controller.message(landlord, req, { text: "   " })).rejects.toThrow("needs some text");
  });

  it("slows down a landlord sending more than 30 messages a minute", async () => {
    for (let i = 0; i < 30; i++) await t.controller.message(landlord, req, { text: "Hi" });
    await expect(t.controller.message(landlord, req, { text: "Hi" })).rejects.toMatchObject({ status: 429 });
  });
});

describe("channelOf", () => {
  it("tells the app, the website and WhatsApp apart", () => {
    expect(channelOf("app:u:0193f0aa")).toBe("app");
    expect(channelOf("app:g:0123456789abcdef0123456789abcdef")).toBe("app");
    expect(channelOf("web:0123456789abcdef0123456789abcdef")).toBe("web");
    expect(channelOf("2348030000002")).toBe("whatsapp");
  });
});

import { channelBreak, fromReply, fromThread, mine, openIndex, textParts, waitingForTap } from "./thread";
import type { ThreadRow } from "./kiana";

const at = "2026-12-23T10:00:00.000Z";
const row = (r: Partial<ThreadRow>): ThreadRow => ({ direction: "out", body: "", at, channel: "app", here: true, ...r });

describe("chat thread rules", () => {
  it("lets only Kiana's latest message in this chat be answered", () => {
    const question = fromReply({ type: "buttons", text: "Ready?", buttons: [{ id: "ch:a:yes", title: "Yes" }], strict: true }, at);
    expect(openIndex([question])).toBe(0);
    expect(waitingForTap([question])).toBe(true);
    // Once the landlord has answered, the old options are history.
    expect(openIndex([question, mine("Yes", at)])).toBe(-1);
    expect(waitingForTap([question, mine("Yes", at)])).toBe(false);
  });

  it("keeps a question asked on WhatsApp from blocking the app", () => {
    const msgs = fromThread([row({ channel: "whatsapp", here: false, body: "Ready?", message: { type: "buttons", text: "Ready?", buttons: [{ id: "ch:a:yes", title: "Yes" }], strict: true } })]);
    expect(openIndex(msgs)).toBe(-1);
    expect(waitingForTap(msgs)).toBe(false);
  });

  it("lets the landlord type when the options are only suggestions", () => {
    const msgs = [fromReply({ type: "buttons", text: "Anything else?", buttons: [{ id: "qr:Menu", title: "Menu" }] }, at)];
    expect(openIndex(msgs)).toBe(0);
    expect(waitingForTap(msgs)).toBe(false);
  });

  it("treats a document as a question only a tap answers", () => {
    const doc = { kind: "TERMS_OF_USE" as const, title: "Kiataker's Terms of Use", version: "TU-1", company: "KIA TAKER LTD", summary: "s", acceptLine: "a", privacy: null };
    expect(waitingForTap([fromReply({ type: "document", text: "Please review", doc, buttons: [] }, at)])).toBe(true);
  });

  it("marks where the conversation moved between channels, and nothing when it never did", () => {
    const merged = fromThread([row({ channel: "whatsapp", here: false, direction: "in", body: "Hi" }), row({ channel: "whatsapp", here: false, body: "Hello" }), row({ direction: "in", body: "Hi again" })]);
    expect(merged.map((_, i) => channelBreak(merged, i))).toEqual(["On WhatsApp", null, "In the app"]);
    const appOnly = fromThread([row({ direction: "in", body: "Hi" }), row({ body: "Hello" })]);
    expect(appOnly.map((_, i) => channelBreak(appOnly, i))).toEqual([null, null]);
  });

  it("shows the landlord's messages on their side and Kiana's plain replies on hers", () => {
    const msgs = fromThread([row({ direction: "in", body: "Hi" }), row({ body: "Hello 👋" })]);
    expect(msgs.map((m) => [m.side, m.text])).toEqual([["me", "Hi"], ["kiana", "Hello 👋"]]);
  });

  it("formats *bold* and makes links tappable", () => {
    expect(textParts("*Terms* at kiataker.ng/terms or https://kiataker.ng/a.")).toEqual([
      { text: "Terms", bold: true },
      { text: " at " },
      { text: "kiataker.ng/terms", url: "https://kiataker.ng/terms" },
      { text: " or " },
      { text: "https://kiataker.ng/a.", url: "https://kiataker.ng/a" },
    ]);
  });
});

/**
 * Kiana in the app: the same conversation engine as WhatsApp and the website chat.
 *
 * - Signed in, the landlord's login is the identity (/me/chat/...), and the thread is their whole
 *   conversation with Kiana on WhatsApp, the website and the app.
 * - Signed out, the chat runs on a session id the API issues (/chat/app/guest/...), kept on this
 *   phone, so someone with no account can set one up. It is forgotten on sign-in and sign-out, so
 *   the next person on a shared phone never sees it.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import { api } from "../api/client";

const ButtonSchema = z.object({ id: z.string(), title: z.string() });
const ItemSchema = z.object({ id: z.string(), title: z.string(), description: z.string().optional() });
const DocSchema = z.object({
  kind: z.enum(["TERMS_OF_USE", "MANDATE"]),
  title: z.string(),
  version: z.string(),
  company: z.string(),
  summary: z.string(),
  acceptLine: z.string(),
  privacy: z.string().nullable(),
  link: z.string().optional(),
});

/** `strict`: a fixed-choice question. Only a tap answers it, so the text box waits. */
export const ChatOutSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("buttons"), text: z.string(), buttons: z.array(ButtonSchema), strict: z.boolean().optional() }),
  z.object({ type: z.literal("list"), text: z.string(), button: z.string(), items: z.array(ItemSchema), strict: z.boolean().optional() }),
  z.object({ type: z.literal("document"), text: z.string(), doc: DocSchema, buttons: z.array(ButtonSchema) }),
]);
export type ChatOut = z.infer<typeof ChatOutSchema>;
export type ChatButton = z.infer<typeof ButtonSchema>;
export type ChatItem = z.infer<typeof ItemSchema>;
export type ChatDoc = z.infer<typeof DocSchema>;

const RepliesSchema = z.object({ messages: z.array(ChatOutSchema) });

/** `here`: said in this chat, so its options can still be tapped; other channels' messages are history. */
const ThreadRowSchema = z.object({
  direction: z.string(),
  body: z.string(),
  at: z.string(),
  channel: z.string(),
  here: z.boolean(),
  // An option card the app can't draw still shows as its text.
  message: ChatOutSchema.optional().catch(undefined),
});
export type ThreadRow = z.infer<typeof ThreadRowSchema>;

const DocTextSchema = z.object({
  title: z.string(),
  version: z.string(),
  company: z.string(),
  preamble: z.string(),
  sections: z.array(z.object({ heading: z.string(), body: z.string() })),
});
export type ChatDocText = z.infer<typeof DocTextSchema>;

export type ChatInput = { text?: string; replyId?: string };

const GUEST_KEY = "kt_kiana_guest";

async function guestSession(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(GUEST_KEY);
    if (saved && /^[a-f0-9]{32}$/.test(saved)) return saved;
  } catch {
    /* storage unavailable: start a new chat */
  }
  const { sessionId } = z.object({ sessionId: z.string() }).parse(await api.post("/chat/app/guest", {}, { auth: false }));
  try {
    await AsyncStorage.setItem(GUEST_KEY, sessionId);
  } catch {
    /* the chat lasts for this visit only */
  }
  return sessionId;
}

/** The chat before sign-in, if one was started on this phone. Never creates one. */
async function savedGuestSession(): Promise<string | null> {
  try {
    const saved = await AsyncStorage.getItem(GUEST_KEY);
    return saved && /^[a-f0-9]{32}$/.test(saved) ? saved : null;
  } catch {
    return null;
  }
}

export async function forgetGuestChat(): Promise<void> {
  try {
    await AsyncStorage.removeItem(GUEST_KEY);
  } catch {
    /* nothing kept */
  }
}

export const kianaApi = {
  thread: async (signedIn: boolean): Promise<ThreadRow[]> => {
    if (signedIn) return z.array(ThreadRowSchema).parse(await api.get("/me/chat/thread"));
    const session = await savedGuestSession();
    if (!session) return [];
    return z.array(ThreadRowSchema).parse(await api.get(`/chat/app/guest/thread/${session}`, { auth: false }));
  },

  send: async (signedIn: boolean, input: ChatInput): Promise<ChatOut[]> => {
    if (signedIn) return RepliesSchema.parse(await api.post("/me/chat/message", input)).messages;
    const sessionId = await guestSession();
    return RepliesSchema.parse(await api.post("/chat/app/guest/message", { sessionId, ...input }, { auth: false })).messages;
  },

  /** The full text of a document Kiana asks the landlord to accept, opened from its card. */
  document: async (kind: ChatDoc["kind"]): Promise<ChatDocText> =>
    DocTextSchema.parse(await api.get(`/chat/web/document/${kind}`, { auth: false })),
};

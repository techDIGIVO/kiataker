/**
 * Expo push transport. Sends notifications to registered devices through Expo's
 * push service (https://exp.host/--/api/v2/push/send). Dependency-free (plain fetch),
 * fire-and-forget, and never throws — a push failure must not break the caller.
 * Only well-formed Expo push tokens are sent.
 */
export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export function isExpoPushToken(token: string): boolean {
  return /^Expo(nent)?PushToken\[.+\]$/.test(token) || /^[A-Za-z0-9_-]{20,}$/.test(token);
}

export async function sendExpoPush(messages: ExpoPushMessage[]): Promise<{ sent: number; errors: number }> {
  const valid = messages.filter((m) => isExpoPushToken(m.to));
  if (valid.length === 0) return { sent: 0, errors: 0 };
  try {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(valid.map((m) => ({ to: m.to, title: m.title, body: m.body, data: m.data ?? {}, sound: "default" }))),
    });
    if (!res.ok) return { sent: 0, errors: valid.length };
    return { sent: valid.length, errors: 0 };
  } catch {
    return { sent: 0, errors: valid.length };
  }
}

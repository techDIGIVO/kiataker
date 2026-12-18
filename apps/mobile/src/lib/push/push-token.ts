/**
 * Tracks the Expo push token registered this session so sign-out can unregister it
 * (SI-APP-08). Kept in its own module to avoid an auth ⇄ push import cycle.
 */
import { pushApi } from "../api/endpoints";

let lastPushToken: string | null = null;

export function setLastPushToken(token: string | null): void {
  lastPushToken = token;
}

/** Best-effort: unregister this device's push token on sign-out. */
export async function unregisterPushDevice(): Promise<void> {
  if (!lastPushToken) return;
  try {
    await pushApi.unregister(lastPushToken);
  } catch {
    /* non-fatal */
  }
  lastPushToken = null;
}

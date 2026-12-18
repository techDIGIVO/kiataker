/**
 * Push registration. After sign-in on a real device, request permission, get the
 * Expo push token and register it with the API. No-op on web and non-fatal on any
 * failure (push simply won't deliver until EAS credentials are configured).
 */
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { pushApi } from "../api/endpoints";
import { setLastPushToken } from "./push-token";
import { useAuth } from "../auth/auth-context";

// Show foreground notifications as a banner.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export function PushBootstrap() {
  const { status } = useAuth();
  const router = useRouter();
  const done = useRef(false);

  // ACT-07: tapping a decision_waiting push opens the Decisions tab (never a tenant/amount screen).
  useEffect(() => {
    if (Platform.OS === "web") return;
    const sub = Notifications.addNotificationResponseReceivedListener(() => {
      router.navigate("/(tabs)");
    });
    return () => sub.remove();
  }, [router]);

  useEffect(() => {
    // Sign-out unregisters this device, so the next sign-in registers it again.
    if (status !== "signedIn") {
      done.current = false;
      return;
    }
    if (done.current || Platform.OS === "web") return;
    done.current = true;
    (async () => {
      try {
        const existing = await Notifications.getPermissionsAsync();
        let granted = existing.status === "granted";
        if (!granted) granted = (await Notifications.requestPermissionsAsync()).status === "granted";
        if (!granted) return;
        const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
        const tokenResp = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
        setLastPushToken(tokenResp.data);
        await pushApi.register(tokenResp.data, Platform.OS === "ios" ? "ios" : "android");
      } catch {
        /* non-fatal */
      }
    })();
  }, [status]);

  return null;
}

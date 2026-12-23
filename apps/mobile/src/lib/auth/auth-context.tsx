/**
 * Auth/session provider. Owns the signed-in landlord and the token lifecycle:
 * restores a session on launch, verifies an OTP, and signs out (clearing the
 * keychain). A failed token refresh anywhere in the app flips state to signed-out
 * via the API client's forced-sign-out handler.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import type { Me } from "@kiataker/contracts";
import { authApi, type OtpChannel } from "../api/endpoints";
import { ApiError, setForcedSignOutHandler } from "../api/client";
import { queryClient } from "../query/client";
import { unregisterPushDevice } from "../push/push-token";
import { forgetGuestChat } from "../chat/kiana";
import { loadTokens, saveTokens, clearTokens } from "./token-storage";

type Status = "loading" | "signedOut" | "signedIn";

interface AuthValue {
  status: Status;
  me: Me | null;
  sendCode: (channel: OtpChannel, target: string) => Promise<{ devCode?: string }>;
  verifyCode: (channel: OtpChannel, target: string, code: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  refreshMe: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

/** A short, human-readable label for this device, shown in the Devices list (SI-APP-08). */
function deviceLabel(): string {
  if (Platform.OS === "ios") return "iPhone · Kiataker app";
  if (Platform.OS === "android") return "Android · Kiataker app";
  return "Web browser · Kiataker";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const signOut = useCallback(async () => {
    // Revoke the server session and unregister push before clearing local tokens,
    // so a signed-out device stops receiving data and alerts (SI-APP-08). All three
    // steps are best-effort: sign-out must always complete locally.
    const tokens = await loadTokens();
    await unregisterPushDevice();
    if (tokens?.refreshToken) {
      try {
        await authApi.logout(tokens.refreshToken);
      } catch {
        /* non-fatal: still clear locally */
      }
    }
    await clearTokens();
    // Nothing from this account stays on the device for whoever signs in next.
    queryClient.clear();
    await forgetGuestChat();
    if (mounted.current) {
      setMe(null);
      setStatus("signedOut");
    }
  }, []);

  // Restore a session on launch.
  useEffect(() => {
    (async () => {
      const tokens = await loadTokens();
      if (!tokens) {
        if (mounted.current) setStatus("signedOut");
        return;
      }
      try {
        const profile = await authApi.me();
        if (mounted.current) {
          setMe(profile);
          setStatus("signedIn");
        }
      } catch (e) {
        // Offline at launch: keep the session; the screens show their offline state and retry.
        if (e instanceof ApiError && e.isOffline) {
          if (mounted.current) setStatus("signedIn");
          return;
        }
        await clearTokens();
        if (mounted.current) setStatus("signedOut");
      }
    })();
  }, []);

  // A failed refresh deep in the app forces sign-out.
  useEffect(() => {
    setForcedSignOutHandler(() => {
      queryClient.clear();
      if (mounted.current) {
        setMe(null);
        setStatus("signedOut");
      }
    });
    return () => setForcedSignOutHandler(null);
  }, []);

  const sendCode = useCallback(async (channel: OtpChannel, target: string) => {
    const res = await authApi.sendCode(channel, target);
    return { devCode: res.devCode };
  }, []);

  const verifyCode = useCallback(async (channel: OtpChannel, target: string, code: string) => {
    const pair = await authApi.verifyCode(channel, target, code, deviceLabel());
    await saveTokens({ accessToken: pair.accessToken, refreshToken: pair.refreshToken });
    await forgetGuestChat();
    const profile = await authApi.me();
    if (mounted.current) {
      setMe(profile);
      setStatus("signedIn");
    }
  }, []);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    const pair = await authApi.login(email, password, deviceLabel());
    await saveTokens({ accessToken: pair.accessToken, refreshToken: pair.refreshToken });
    await forgetGuestChat();
    const profile = await authApi.me();
    if (mounted.current) {
      setMe(profile);
      setStatus("signedIn");
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const profile = await authApi.me();
      if (mounted.current) setMe(profile);
    } catch {
      /* handled by the client's refresh/sign-out path */
    }
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ status, me, sendCode, verifyCode, signInWithPassword, refreshMe, signOut }),
    [status, me, sendCode, verifyCode, signInWithPassword, refreshMe, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

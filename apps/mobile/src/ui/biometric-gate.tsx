/**
 * Wraps the app and, when the user has turned on biometric lock (SI-APP-07),
 * covers the UI with a lock screen until Face ID / fingerprint clears it. Re-locks
 * when the app returns from the background. Transparent no-op on web and when the
 * user is signed out or has no biometric enrolled.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { useAuth } from "@/lib/auth/auth-context";
import {
  authenticateBiometric,
  isBiometricLockEnabled,
  isBiometricSupported,
} from "@/lib/auth/biometric";
import { useTheme } from "@/theme/theme-context";
import { font } from "@/theme/tokens";
import { Body, Button, Muted } from "@/ui/primitives";
import { Icon } from "@/ui/icon";

export function BiometricGate({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { colors: c } = useTheme();
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const enabled = useRef(false);

  // When the session changes, decide whether to lock.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (status !== "signedIn") {
        enabled.current = false;
        setLocked(false);
        return;
      }
      const on = (await isBiometricLockEnabled()) && (await isBiometricSupported());
      enabled.current = on;
      if (!cancelled) setLocked(on);
    })();
    return () => {
      cancelled = true;
    };
  }, [status]);

  // Re-lock whenever the app comes back to the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active" && status === "signedIn" && enabled.current) setLocked(true);
    });
    return () => sub.remove();
  }, [status]);

  const unlock = useCallback(async () => {
    setBusy(true);
    const ok = await authenticateBiometric();
    setBusy(false);
    if (ok) setLocked(false);
  }, []);

  // Prompt automatically as soon as the lock appears.
  useEffect(() => {
    if (locked) void unlock();
  }, [locked, unlock]);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {locked ? (
        <View style={[StyleSheet.absoluteFill, styles.lock, { backgroundColor: c.screen }]}>
          <View style={[styles.badge, { backgroundColor: c.tint }]}>
            <Icon name="shield" color={c.tintInk} size={34} />
          </View>
          <Body style={{ fontFamily: font.headingBold, fontSize: 20, color: c.ink, marginTop: 18 }}>
            Kiataker is locked
          </Body>
          <Muted style={{ fontSize: 13, marginTop: 6, textAlign: "center", paddingHorizontal: 40 }}>
            Unlock with Face ID or your fingerprint to continue.
          </Muted>
          <Button label="Unlock" icon="shield" onPress={unlock} loading={busy} style={{ marginTop: 22, minWidth: 180 }} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  lock: { alignItems: "center", justifyContent: "center", zIndex: 100 },
  badge: { width: 76, height: 76, borderRadius: 24, alignItems: "center", justifyContent: "center" },
});

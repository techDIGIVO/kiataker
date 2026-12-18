import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { authApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { useTheme } from "@/theme/theme-context";
import { font, radius } from "@/theme/tokens";
import { Screen } from "@/ui/screen";
import { Body, Button, Display, GlassView, Muted } from "@/ui/primitives";
import { Icon } from "@/ui/icon";

export default function ForgotPassword() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [devToken, setDevToken] = useState<string | undefined>(undefined);

  async function onSubmit() {
    setError("");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError("Enter a valid email address.");
    setBusy(true);
    try {
      const res = await authApi.forgotPassword(email.trim());
      setSent(true);
      setDevToken(res.devResetToken);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't start recovery. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.back}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn}>
          <Icon name="chevron-left" color={c.tintInk} size={19} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Back</Body>
        </Pressable>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.wrap}>
          <View style={[styles.logo, { backgroundColor: c.tint }]}>
            <Icon name="mail" color={c.tintInk} size={28} />
          </View>
          <Display style={{ fontSize: 22, marginTop: 14 }}>Reset your password</Display>
          <Muted style={{ marginTop: 4, fontSize: 12.5 }}>
            Enter your email and we&apos;ll send a link to set a new password.
          </Muted>

          {sent ? (
            <View style={{ marginTop: 20 }}>
              <View style={[styles.note, { backgroundColor: c.tint }]}>
                <Icon name="check" color={c.tintInk} size={16} />
                <Muted style={{ color: c.tintInk, flex: 1, fontSize: 12 }}>
                  If that email is on an account, we&apos;ve sent a reset link. Check your inbox.
                </Muted>
              </View>
              {devToken ? (
                <Button
                  label="Continue to reset (dev)"
                  icon="arrow-right"
                  variant="outline"
                  onPress={() => router.push({ pathname: "/(auth)/reset-password", params: { token: devToken } })}
                  style={{ marginTop: 14 }}
                />
              ) : null}
              <Pressable onPress={() => router.replace("/(auth)/sign-in")} hitSlop={8} style={{ marginTop: 16, alignSelf: "center" }}>
                <Body style={{ color: c.tintInk, fontFamily: font.bodySemi, fontSize: 13 }}>Back to sign in</Body>
              </Pressable>
            </View>
          ) : (
            <>
              <GlassView radius={radius.field} style={styles.field}>
                <Icon name="mail" color={c.tintInk} size={19} />
                <TextInput
                  style={[styles.input, { color: c.ink }]}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  placeholder="name@example.com"
                  placeholderTextColor={c.ink3}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onSubmitEditing={onSubmit}
                />
              </GlassView>
              {error ? <Body style={{ color: c.danger, marginTop: 12, fontSize: 13.5 }}>{error}</Body> : null}
              <Button label="Send reset link" icon="arrow-right" onPress={onSubmit} loading={busy} style={{ marginTop: 16 }} />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { paddingHorizontal: 16, paddingTop: 4 },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  wrap: { flex: 1, paddingHorizontal: 22, justifyContent: "center" },
  logo: { width: 60, height: 60, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  field: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 15, paddingVertical: 4, marginTop: 18 },
  input: { flex: 1, fontFamily: font.body, fontSize: 15, paddingVertical: 13 },
  note: { flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 16, padding: 12 },
});

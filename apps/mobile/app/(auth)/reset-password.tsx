import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { authApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { useTheme } from "@/theme/theme-context";
import { font, radius } from "@/theme/tokens";
import { Screen } from "@/ui/screen";
import { Body, Button, Display, GlassView, Muted } from "@/ui/primitives";
import { Icon } from "@/ui/icon";

export default function ResetPassword() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const params = useLocalSearchParams<{ token?: string }>();
  const [token, setToken] = useState(params.token ? String(params.token) : "");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function onReset() {
    setError("");
    if (token.replace(/[\s-]/g, "").length < 10) return setError("Type the 10-character code from your email.");
    if (next.length < 8) return setError("Your new password is at least 8 characters.");
    if (next !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      await authApi.resetPassword(token.trim(), next);
      setDone(true);
      setTimeout(() => router.replace("/(auth)/password"), 1000);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't reset your password. Request a new link.");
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
          <Display style={{ fontSize: 22 }}>Set a new password</Display>
          <Muted style={{ marginTop: 4, fontSize: 12.5 }}>Choose a new password for your account.</Muted>

          {!params.token ? (
            <GlassView radius={radius.field} style={[styles.field, { marginTop: 18 }]}>
              <Icon name="link" color={c.tintInk} size={19} />
              <TextInput
                style={[styles.input, { color: c.ink }]}
                value={token}
                onChangeText={setToken}
                placeholder="Code from your email, e.g. K7Q2M-9XDP4"
                placeholderTextColor={c.ink3}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </GlassView>
          ) : null}

          <GlassView radius={radius.field} style={[styles.field, { marginTop: params.token ? 18 : 10 }]}>
            <Icon name="shield" color={c.tintInk} size={19} />
            <TextInput
              style={[styles.input, { color: c.ink }]}
              value={next}
              onChangeText={setNext}
              placeholder="New password"
              placeholderTextColor={c.ink3}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
          </GlassView>

          <GlassView radius={radius.field} style={[styles.field, { marginTop: 10 }]}>
            <Icon name="check" color={c.tintInk} size={19} />
            <TextInput
              style={[styles.input, { color: c.ink }]}
              value={confirm}
              onChangeText={setConfirm}
              placeholder="Confirm new password"
              placeholderTextColor={c.ink3}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={onReset}
            />
          </GlassView>

          {error ? <Body style={{ color: c.danger, marginTop: 12, fontSize: 13.5 }}>{error}</Body> : null}
          {done ? <Body style={{ color: c.tintInk, marginTop: 12, fontSize: 13.5 }}>Password reset. You can sign in now.</Body> : null}
          <Button label="Reset password" icon="check" onPress={onReset} loading={busy} disabled={done} style={{ marginTop: 16 }} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { paddingHorizontal: 16, paddingTop: 4 },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  wrap: { flex: 1, paddingHorizontal: 22, justifyContent: "center" },
  field: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 15, paddingVertical: 4 },
  input: { flex: 1, fontFamily: font.body, fontSize: 15, paddingVertical: 13 },
});

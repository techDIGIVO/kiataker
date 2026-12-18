import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Body, Button, Display, GlassView, Muted } from "@/ui/primitives";
import { Screen } from "@/ui/screen";
import { Icon } from "@/ui/icon";
import { useTheme } from "@/theme/theme-context";
import { font, radius } from "@/theme/tokens";
import { useAuth } from "@/lib/auth/auth-context";
import { ApiError } from "@/lib/api/client";

export default function PasswordSignIn() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const { signInWithPassword } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onSignIn() {
    setError("");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError("Enter a valid email address.");
    if (password.length < 8) return setError("Your password is at least 8 characters.");
    setBusy(true);
    try {
      await signInWithPassword(email.trim(), password);
      // On success the auth layout redirects to the app automatically.
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't sign you in. Try again.");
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
            <Icon name="lock" color={c.tintInk} size={28} />
          </View>
          <Display style={{ fontSize: 22, marginTop: 14 }}>Sign in with password</Display>
          <Muted style={{ marginTop: 4, fontSize: 12.5 }}>Use the email and password on your account.</Muted>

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
              textContentType="username"
            />
          </GlassView>

          <GlassView radius={radius.field} style={[styles.field, { marginTop: 10 }]}>
            <Icon name="lock" color={c.tintInk} size={19} />
            <TextInput
              style={[styles.input, { color: c.ink }]}
              value={password}
              onChangeText={setPassword}
              placeholder="Your password"
              placeholderTextColor={c.ink3}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="password"
              onSubmitEditing={onSignIn}
            />
          </GlassView>

          {error ? <Body style={{ color: c.danger, marginTop: 12, fontSize: 13.5 }}>{error}</Body> : null}
          <Button label="Sign in" icon="arrow-right" onPress={onSignIn} loading={busy} style={{ marginTop: 16 }} />

          <Pressable onPress={() => router.push("/(auth)/forgot-password")} hitSlop={8} style={{ marginTop: 16, alignSelf: "center" }}>
            <Body style={{ color: c.tintInk, fontFamily: font.bodySemi, fontSize: 13 }}>Forgot password?</Body>
          </Pressable>
          <Pressable onPress={() => router.back()} hitSlop={8} style={{ marginTop: 12, alignSelf: "center" }}>
            <Body style={{ color: c.ink3, fontFamily: font.bodySemi, fontSize: 13 }}>Use a one-time code instead</Body>
          </Pressable>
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
  field: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 15, paddingVertical: 4, marginTop: 10 },
  input: { flex: 1, fontFamily: font.body, fontSize: 15, paddingVertical: 13 },
});

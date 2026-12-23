import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Body, Button, Display, GlassView, Muted, Segment } from "@/ui/primitives";
import { Screen } from "@/ui/screen";
import { Logo } from "@/ui/logo";
import { Icon } from "@/ui/icon";
import { useTheme } from "@/theme/theme-context";
import { font, radius } from "@/theme/tokens";
import { useAuth } from "@/lib/auth/auth-context";
import type { OtpChannel } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";

type Channel = Extract<OtpChannel, "WHATSAPP" | "EMAIL">;

/**
 * WhatsApp sign-in codes need Meta's approved authentication template. Until it is live, the
 * API doesn't deliver them, so the app offers email only unless the build turns WhatsApp on.
 */
const WHATSAPP_SIGN_IN = process.env.EXPO_PUBLIC_WHATSAPP_SIGN_IN === "1";

export default function SignIn() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const { sendCode } = useAuth();
  const [channel, setChannel] = useState<Channel>(WHATSAPP_SIGN_IN ? "WHATSAPP" : "EMAIL");
  // In dev/demo builds, prefill a seeded landlord so sign-in works without knowing
  // the number (production builds start empty).
  const [phone, setPhone] = useState(__DEV__ ? "+2348030000002" : "+234 ");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const target = channel === "WHATSAPP" ? phone.replace(/\s+/g, "") : email.trim();

  async function onSend() {
    setError("");
    if (channel === "WHATSAPP" && target.replace(/\D/g, "").length < 10) return setError("Enter your WhatsApp number.");
    if (channel === "EMAIL" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)) return setError("Enter a valid email address.");
    setBusy(true);
    try {
      const { devCode } = await sendCode(channel, target);
      router.push({ pathname: "/(auth)/verify", params: { channel, target, devCode: devCode ?? "" } });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't send your code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.wrap}>
          <Logo width={236} />
          <Display style={{ fontSize: 23, marginTop: 22 }}>Welcome back</Display>
          <Muted style={{ marginTop: 4, fontSize: 13 }}>Collect your rent, we&apos;ll handle the rest.</Muted>

          {WHATSAPP_SIGN_IN ? (
          <View style={{ marginTop: 18 }}>
            <Segment
              options={[
                { key: "WHATSAPP", label: "WhatsApp" },
                { key: "EMAIL", label: "Email" },
              ]}
              value={channel}
              onChange={(k) => setChannel(k as Channel)}
            />
          </View>
          ) : (
            <Muted style={{ marginTop: 18, fontSize: 12.5, lineHeight: 18 }}>
              Use the email you confirmed with Kiana. No email on record yet? Message Kiana on WhatsApp and tap Add your email.
            </Muted>
          )}

          <GlassView radius={radius.field} style={styles.field}>
            <Icon name={channel === "WHATSAPP" ? "smartphone" : "mail"} color={c.tintInk} size={19} />
            {channel === "WHATSAPP" ? (
              <TextInput testID="signin-phone" style={[styles.input, { color: c.ink }]} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+234 802 445 1190" placeholderTextColor={c.ink3} autoCapitalize="none" />
            ) : (
              <TextInput style={[styles.input, { color: c.ink }]} value={email} onChangeText={setEmail} keyboardType="email-address" placeholder="name@example.com" placeholderTextColor={c.ink3} autoCapitalize="none" autoCorrect={false} />
            )}
          </GlassView>

          {error ? <Body style={{ color: c.danger, marginTop: 12, fontSize: 13.5 }}>{error}</Body> : null}
          <Button label="Send my code" icon="arrow-right" onPress={onSend} loading={busy} style={{ marginTop: 16 }} />

          <Pressable onPress={() => router.push("/(auth)/password")} hitSlop={8} style={{ marginTop: 16, alignSelf: "center" }}>
            <Body style={{ color: c.tintInk, fontFamily: font.bodySemi, fontSize: 13 }}>Use password instead</Body>
          </Pressable>

          <Button label="New to Kiataker? Chat with Kiana" icon="chat" variant="outline" onPress={() => router.push("/kiana")} style={{ marginTop: 16 }} />

          <View style={[styles.note, { backgroundColor: c.tint }]}>
            <Icon name="lock" color={c.tintInk} size={16} />
            <Muted style={{ color: c.tintInk, flex: 1, fontSize: 11 }}>We never ask for your card details.</Muted>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, paddingHorizontal: 22, justifyContent: "center" },
  wordmark: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 },
  mark: { width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  field: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 15, paddingVertical: 4, marginTop: 10 },
  input: { flex: 1, fontFamily: font.body, fontSize: 15, paddingVertical: 13 },
  note: { flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 16, padding: 12, marginTop: 16 },
});

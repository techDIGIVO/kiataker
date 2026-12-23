import { useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Body, Button, Display, Muted } from "@/ui/primitives";
import { Screen } from "@/ui/screen";
import { Icon } from "@/ui/icon";
import { useTheme } from "@/theme/theme-context";
import { font, radius } from "@/theme/tokens";
import { useAuth } from "@/lib/auth/auth-context";
import type { OtpChannel } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";

const LEN = 6;

export default function Verify() {
  const { channel, target, devCode } = useLocalSearchParams<{ channel: OtpChannel; target: string; devCode?: string }>();
  const { colors: c } = useTheme();
  const router = useRouter();
  const { verifyCode } = useAuth();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [code, setCode] = useState(__DEV__ && devCode ? String(devCode) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // No account for this contact: Kiana can set one up.
  const [noAccount, setNoAccount] = useState(false);

  const channelWord = channel === "EMAIL" ? "email" : "WhatsApp";

  async function onVerify(value = code) {
    if (value.length !== LEN) return setError("Enter the 6-digit code.");
    setError("");
    setBusy(true);
    try {
      await verifyCode(channel as OtpChannel, String(target), value);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That code didn't work. Try again.");
      setNoAccount(e instanceof ApiError && e.status === 404);
      setBusy(false);
    }
  }
  function onChange(next: string) {
    const digits = next.replace(/\D/g, "").slice(0, LEN);
    setCode(digits);
    if (error) setError("");
    if (noAccount) setNoAccount(false);
    if (digits.length === LEN) onVerify(digits);
  }

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.back}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn}>
          <Icon name="chevron-left" color={c.tintInk} size={19} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Back</Body>
        </Pressable>
      </View>
      <View style={styles.wrap}>
        <View style={[styles.logo, { backgroundColor: c.tint }]}>
          <Icon name="message" color={c.tintInk} size={30} />
        </View>
        <Display style={{ fontSize: 22, marginTop: 14, textAlign: "center" }}>Enter your code</Display>
        <Muted style={{ marginTop: 6, textAlign: "center", fontSize: 12.5 }}>Sent to your {channelWord}</Muted>
        <Body style={{ fontFamily: font.bodySemi, textAlign: "center", marginTop: 1 }}>{String(target)}</Body>

        <Pressable style={styles.cells} onPress={() => inputRef.current?.focus()}>
          {Array.from({ length: LEN }).map((_, i) => (
            <View key={i} style={[styles.cell, { borderColor: c.cardline, backgroundColor: c.card }, i < code.length && { borderColor: c.mint, backgroundColor: c.tint }]}>
              <Body style={{ fontFamily: font.headingBold, fontSize: 20, color: i < code.length ? c.tintInk : c.ink }}>{code[i] ?? ""}</Body>
            </View>
          ))}
        </Pressable>
        <TextInput ref={inputRef} value={code} onChangeText={onChange} keyboardType="number-pad" maxLength={LEN} autoFocus style={styles.hidden} textContentType="oneTimeCode" />

        {error ? <Body style={{ color: c.danger, marginTop: 12, fontSize: 13.5, textAlign: "center" }}>{error}</Body> : null}
        {noAccount ? (
          <Button label="Chat with Kiana to set up your account" icon="chat" onPress={() => router.push("/kiana")} style={{ marginTop: 18 }} />
        ) : (
          <Button label="Verify and continue" icon="check" onPress={() => onVerify()} loading={busy} style={{ marginTop: 18 }} />
        )}
        <Muted style={{ textAlign: "center", marginTop: 12, fontSize: 11.5 }}>Didn&apos;t get it? Resend in 0:24</Muted>

        {__DEV__ && devCode ? <Muted style={{ textAlign: "center", marginTop: 8, color: c.info }}>Dev mode code: {String(devCode)}</Muted> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { paddingHorizontal: 16, paddingTop: 4 },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  wrap: { flex: 1, paddingHorizontal: 22, justifyContent: "center", alignItems: "center" },
  logo: { width: 66, height: 66, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  cells: { flexDirection: "row", gap: 8, marginTop: 20, alignSelf: "stretch" },
  cell: { flex: 1, height: 52, borderWidth: 1, borderRadius: radius.field, alignItems: "center", justifyContent: "center" },
  hidden: { position: "absolute", opacity: 0, height: 1, width: 1 },
});

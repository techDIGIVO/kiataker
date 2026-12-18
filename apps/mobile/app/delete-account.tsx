import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { meApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme-context";
import { font, radius } from "@/theme/tokens";
import { Screen } from "@/ui/screen";
import { Body, Button, Display, GlassView, Muted } from "@/ui/primitives";
import { Icon } from "@/ui/icon";

const CONFIRM_WORD = "DELETE";

export default function DeleteAccount() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const { signOut } = useAuth();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const confirmed = typed.trim().toUpperCase() === CONFIRM_WORD;

  async function onDelete() {
    if (!confirmed || busy) return;
    setBusy(true);
    setError("");
    try {
      await meApi.deleteAccount();
      // The server has revoked every session; clear this device and return to sign-in.
      await signOut();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't delete your account. Try again.");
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
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={[styles.logo, { backgroundColor: c.dangerBg }]}>
          <Icon name="trash" color={c.danger} size={28} />
        </View>
        <Display style={{ fontSize: 22, marginTop: 14 }}>Delete your account</Display>
        <Muted style={{ marginTop: 6, fontSize: 13, lineHeight: 19 }}>
          This permanently closes your Kiataker account and signs you out on every device. It can&apos;t be undone.
        </Muted>

        <GlassView radius={radius.field} style={styles.block}>
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.ink }}>What we erase</Body>
          <Muted style={{ fontSize: 12.5, lineHeight: 19, marginTop: 5 }}>
            Your name and sign-in, your phone and email, your notification settings and devices, and your app sessions.
          </Muted>
        </GlassView>

        <GlassView radius={radius.field} style={styles.block}>
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.ink }}>What the law requires us to keep</Body>
          <Muted style={{ fontSize: 12.5, lineHeight: 19, marginTop: 5 }}>
            Financial and tenancy records, and the activity log, are kept where tax, anti-money-laundering and
            contract-of-record duties apply (NDPA s.34(2)). They&apos;re no longer linked to your identity.
          </Muted>
        </GlassView>

        <Muted style={{ fontSize: 12.5, marginTop: 20 }}>
          Type <Body style={{ fontFamily: font.bodySemi, color: c.ink }}>{CONFIRM_WORD}</Body> to confirm.
        </Muted>
        <GlassView radius={radius.field} style={styles.field}>
          <TextInput
            style={[styles.input, { color: c.ink }]}
            value={typed}
            onChangeText={setTyped}
            placeholder={CONFIRM_WORD}
            placeholderTextColor={c.ink3}
            autoCapitalize="characters"
            autoCorrect={false}
            onSubmitEditing={onDelete}
          />
        </GlassView>

        {error ? <Body style={{ color: c.danger, marginTop: 12, fontSize: 13.5 }}>{error}</Body> : null}

        <Button label="Delete my account" variant="danger" icon="trash" onPress={onDelete} loading={busy} disabled={!confirmed} style={{ marginTop: 18 }} />
        <Pressable onPress={() => router.back()} hitSlop={8} style={{ marginTop: 14, alignSelf: "center" }}>
          <Body style={{ color: c.tintInk, fontFamily: font.bodySemi, fontSize: 13 }}>Keep my account</Body>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { paddingHorizontal: 16, paddingTop: 4 },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  scroll: { paddingHorizontal: 22, paddingBottom: 40 },
  logo: { width: 60, height: 60, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  block: { padding: 14, marginTop: 14 },
  field: { flexDirection: "row", alignItems: "center", paddingHorizontal: 15, marginTop: 8 },
  input: { flex: 1, fontFamily: font.bodySemi, fontSize: 15, letterSpacing: 2, paddingVertical: 13 },
});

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

export default function ChangePassword() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function onSave() {
    setError("");
    if (next.length < 8) return setError("Your new password is at least 8 characters.");
    if (next !== confirm) return setError("The two new passwords don't match.");
    setBusy(true);
    try {
      await authApi.setPassword(next, current || undefined);
      setDone(true);
      setTimeout(() => router.back(), 900);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't update your password. Try again.");
      setBusy(false);
    }
  }

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.back}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn}>
          <Icon name="chevron-left" color={c.tintInk} size={19} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Account</Body>
        </Pressable>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.wrap}>
          <Display style={{ fontSize: 21 }}>Password</Display>
          <Muted style={{ marginTop: 4, fontSize: 12.5 }}>
            Leave the current field blank if you haven&apos;t set a password yet.
          </Muted>

          <Field c={c} icon="lock" value={current} onChange={setCurrent} placeholder="Current password" top />
          <Field c={c} icon="shield" value={next} onChange={setNext} placeholder="New password" />
          <Field c={c} icon="check" value={confirm} onChange={setConfirm} placeholder="Confirm new password" onSubmit={onSave} />

          {error ? <Body style={{ color: c.danger, marginTop: 12, fontSize: 13.5 }}>{error}</Body> : null}
          {done ? <Body style={{ color: c.tintInk, marginTop: 12, fontSize: 13.5 }}>Password updated.</Body> : null}
          <Button label="Save password" icon="check" onPress={onSave} loading={busy} disabled={done} style={{ marginTop: 16 }} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function Field({
  c,
  icon,
  value,
  onChange,
  placeholder,
  top,
  onSubmit,
}: {
  c: ReturnType<typeof useTheme>["colors"];
  icon: "lock" | "shield" | "check";
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  top?: boolean;
  onSubmit?: () => void;
}) {
  return (
    <GlassView radius={radius.field} style={[styles.field, { marginTop: top ? 16 : 10 }]}>
      <Icon name={icon} color={c.tintInk} size={19} />
      <TextInput
        style={[styles.input, { color: c.ink }]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={c.ink3}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={onSubmit}
      />
    </GlassView>
  );
}

const styles = StyleSheet.create({
  back: { paddingHorizontal: 16, paddingTop: 4 },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  wrap: { flex: 1, paddingHorizontal: 22, justifyContent: "center" },
  field: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 15, paddingVertical: 4 },
  input: { flex: 1, fontFamily: font.body, fontSize: 15, paddingVertical: 13 },
});

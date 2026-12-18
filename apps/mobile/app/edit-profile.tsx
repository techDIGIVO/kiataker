import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme-context";
import { font } from "@/theme/tokens";
import { Screen, Avatar } from "@/ui/screen";
import { Body, Button, GlassView, Label, SectionLabel } from "@/ui/primitives";
import { Icon } from "@/ui/icon";

export default function EditProfile() {
  const { me } = useAuth();
  const { colors: c } = useTheme();
  const router = useRouter();
  const [name, setName] = useState(me?.displayName ?? "");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.topbar}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back}>
          <Icon name="chevron-left" color={c.tintInk} size={19} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Profile</Body>
        </Pressable>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.avWrap}>
            <Avatar name={name || "K"} size={76} />
            <View style={[styles.cam, { backgroundColor: c.primary, borderColor: c.screen }]}>
              <Icon name="camera" color="#fff" size={13} />
            </View>
          </View>

          <View style={{ marginTop: 16 }}><SectionLabel>Your details</SectionLabel></View>
          <View style={{ gap: 9 }}>
            <Field label="Display name" value={name} onChange={setName} placeholder="Your name" />
            <Field label="Email" value={email} onChange={setEmail} placeholder="name@example.com" keyboard="email-address" />
            <Field label="WhatsApp" value={phone} onChange={setPhone} placeholder="+234 802 445 1190" keyboard="phone-pad" />
          </View>

          <Button label="Save changes" icon="check" onPress={() => router.back()} style={{ marginTop: 18 }} />
          <Button label="Cancel" variant="ghost" onPress={() => router.back()} style={{ marginTop: 4 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function Field({ label, value, onChange, placeholder, keyboard }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; keyboard?: "default" | "email-address" | "phone-pad" }) {
  const { colors: c } = useTheme();
  return (
    <GlassView radius={15} style={styles.field}>
      <View style={{ flex: 1 }}>
        <Label style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: 0.4, color: c.ink3 }}>{label}</Label>
        <TextInput style={[styles.input, { color: c.ink }]} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.ink3} keyboardType={keyboard ?? "default"} autoCapitalize={keyboard === "email-address" ? "none" : "words"} autoCorrect={false} />
      </View>
      <Icon name="pencil" color={c.ink3} size={17} />
    </GlassView>
  );
}

const styles = StyleSheet.create({
  topbar: { paddingHorizontal: 14, paddingTop: 2 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  scroll: { paddingHorizontal: 18, paddingBottom: 36 },
  avWrap: { alignSelf: "center", marginTop: 6, width: 76, height: 76 },
  cam: { position: "absolute", right: -3, bottom: -3, width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  field: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 9 },
  input: { fontFamily: font.body, fontSize: 13.5, marginTop: 2, paddingVertical: 2 },
});

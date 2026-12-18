import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { meApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { useOutbox } from "@/lib/offline/outbox-context";
import { useTheme } from "@/theme/theme-context";
import { font, radius } from "@/theme/tokens";
import { Body, Button, GlassView, Label, Muted, SectionLabel, Segment, Tag, Title, ToneBubble } from "@/ui/primitives";
import { Screen } from "@/ui/screen";
import { Icon } from "@/ui/icon";

// Report something (WA-11): it opens a case, and our team follows up. Repairs through Kiataker
// aren't available yet, so a repair is reported like anything else.
const CATEGORIES = ["Repair needed", "Tenant", "Rent", "Something else"];
const URGENCIES: { key: "no" | "yes"; label: string }[] = [
  { key: "no", label: "Not urgent" },
  { key: "yes", label: "Urgent" },
];

export default function Report() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const { submit, pending, online } = useOutbox();
  const props = useQuery({ queryKey: ["me", "properties"], queryFn: meApi.properties });

  const [propertyId, setPropertyId] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]!);
  const [description, setDescription] = useState("");
  const [urgency, setUrgency] = useState<"no" | "yes">("no");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<"" | "sent" | "queued">("");

  const property = props.data?.find((p) => p.id === propertyId);

  async function onSubmit() {
    setError("");
    if (!propertyId && (props.data?.length ?? 0) > 0) return setError("Choose a property first.");
    if (description.trim().length < 4) return setError("Add a short description.");
    setBusy(true);
    try {
      const res = await submit(
        { ...(propertyId ? { propertyId } : {}), category, description: description.trim(), urgent: urgency === "yes" },
        property ? property.address : "Your account",
      );
      setDone(res.queued ? "queued" : "sent");
      setDescription("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't send. It will be saved to sync later.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const queued = done === "queued";
    return (
      <Screen edges={["top", "bottom"]}>
        <View style={styles.doneWrap}>
          <View style={[styles.doneIcon, { backgroundColor: queued ? c.warnBg : c.tint }]}>
            <Icon name={queued ? "clock" : "check-circle"} color={queued ? c.warn : c.tintInk} size={38} />
          </View>
          <Title style={{ marginTop: 16, textAlign: "center" }}>{queued ? "Saved offline" : "Report sent"}</Title>
          <Muted style={{ marginTop: 8, textAlign: "center", fontSize: 13 }}>
            {queued ? "You're offline, so this is saved on your device and syncs automatically when you reconnect." : "Thank you. Our team will follow up on this."}
          </Muted>
          <Button label="Done" onPress={() => router.back()} style={{ marginTop: 20 }} />
          <Button label="Report another" variant="ghost" onPress={() => setDone("")} style={{ marginTop: 4 }} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.topbar}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back}>
          <Icon name="chevron-left" color={c.tintInk} size={19} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Back</Body>
        </Pressable>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Title style={{ fontSize: 20 }}>Report something</Title>
          <Muted style={{ marginTop: 2, fontSize: 12 }}>Tell us what happened. Our team will follow up. It works offline too.</Muted>

          {!online ? (
            <View style={[styles.offline, { backgroundColor: c.warnBg }]}>
              <Icon name="cloud-off" color={c.warn} size={16} />
              <Muted style={{ color: c.warn, flex: 1 }}>You&apos;re offline. This will be saved and synced later.</Muted>
            </View>
          ) : null}

          <View style={{ marginTop: 18 }}><Label>Property</Label></View>
          <View style={{ gap: 8, marginTop: 8 }}>
            {props.data?.map((p) => {
              const on = propertyId === p.id;
              return (
                <Pressable key={p.id} onPress={() => setPropertyId(p.id)} style={[styles.radio, { borderColor: on ? c.mint : c.cardline, backgroundColor: on ? c.tint : c.card }]}>
                  <View style={[styles.rd, { borderColor: on ? c.mint : c.ink3 }]}>{on ? <View style={[styles.rdDot, { backgroundColor: c.mint }]} /> : null}</View>
                  <Body numberOfLines={1} style={{ flex: 1, fontSize: 13 }}>{p.address}</Body>
                </Pressable>
              );
            })}
          </View>

          <View style={{ marginTop: 16 }}><Label>Category</Label></View>
          <View style={styles.chips}>
            {CATEGORIES.map((cat) => {
              const on = category === cat;
              return (
                <Pressable key={cat} onPress={() => setCategory(cat)} style={[styles.chip, { backgroundColor: on ? c.primary : c.card, borderColor: on ? c.primary : c.cardline }]}>
                  <Body style={{ fontFamily: font.bodySemi, fontSize: 11, color: on ? "#fff" : c.ink2 }}>{cat}</Body>
                </Pressable>
              );
            })}
          </View>

          <View style={{ marginTop: 16 }}><Label>What happened?</Label></View>
          <GlassView radius={15} style={styles.ta}>
            <TextInput style={[styles.taInput, { color: c.ink }]} value={description} onChangeText={(t) => { setDescription(t); if (error) setError(""); }} placeholder="For example, the kitchen tap in Flat 2 is leaking." placeholderTextColor={c.ink3} multiline />
          </GlassView>

          <View style={{ marginTop: 16, marginBottom: 8 }}><Label>Is it urgent?</Label></View>
          <Segment options={URGENCIES} value={urgency} onChange={setUrgency} />

          {error ? <Body style={{ color: c.danger, marginTop: 12, fontSize: 13.5 }}>{error}</Body> : null}
          <Button label={online ? "Send report" : "Save report"} icon="check" onPress={onSubmit} loading={busy} style={{ marginTop: 18 }} />

          {pending.length > 0 ? (
            <View style={{ marginTop: 4 }}>
              <SectionLabel>Waiting to sync ({pending.length})</SectionLabel>
              {pending.map((it) => (
                <View key={it.id} style={[styles.pending, { backgroundColor: c.card, borderColor: c.cardline }]}>
                  <ToneBubble icon="clock" tone="warn" size={36} iconSize={17} />
                  <View style={{ flex: 1 }}>
                    <Body style={{ fontFamily: font.bodySemi, fontSize: 13 }}>{it.input.category}</Body>
                    <Muted numberOfLines={1} style={{ fontSize: 11 }}>{it.propertyLabel}</Muted>
                  </View>
                  <Tag label="Queued" tone="warn" />
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topbar: { paddingHorizontal: 14, paddingTop: 2 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  scroll: { paddingHorizontal: 18, paddingBottom: 36 },
  offline: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 14, padding: 11, marginTop: 12 },
  radio: { flexDirection: "row", alignItems: "center", gap: 11, borderWidth: 1, borderRadius: 15, paddingVertical: 12, paddingHorizontal: 13 },
  rd: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  rdDot: { width: 10, height: 10, borderRadius: 5 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 8 },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingVertical: 8, paddingHorizontal: 13 },
  ta: { marginTop: 8, padding: 12, minHeight: 86 },
  taInput: { fontFamily: font.body, fontSize: 13, color: "#000", minHeight: 62, textAlignVertical: "top" },
  pending: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 16, padding: 10, marginBottom: 8 },
  doneWrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  doneIcon: { width: 80, height: 80, borderRadius: 26, alignItems: "center", justifyContent: "center" },
});

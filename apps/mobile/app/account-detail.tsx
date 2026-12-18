import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme-context";
import { font } from "@/theme/tokens";
import { Screen, Avatar } from "@/ui/screen";
import { Body, Button, Card, Muted, SectionLabel } from "@/ui/primitives";
import { ListCard, Row } from "@/ui/list";
import { Icon } from "@/ui/icon";

export default function AccountDetail() {
  const { me } = useAuth();
  const { colors: c } = useTheme();
  const router = useRouter();
  const name = me?.displayName ?? "Landlord";

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.topbar}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back}>
          <Icon name="chevron-left" color={c.tintInk} size={19} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Account</Body>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.phead}>
          <Avatar name={name} size={72} />
          <Body style={{ fontFamily: font.headingBold, fontSize: 19, color: c.ink, marginTop: 10 }}>{name}</Body>
          <View style={styles.chips}>
            <Chip label="Landlord" />
            <Chip label="Tier 3" accent />
          </View>
        </View>

        <SectionLabel>Profile</SectionLabel>
        <Card>
          <Prow k="Display name" v={name} first />
          <Prow k="WhatsApp" v="+234 802 ••• 190" />
          <Prow k="Email" v="b•••@gmail.com" />
          <Prow k="Member since" v="Aug 2026" />
        </Card>

        <View style={{ marginTop: 16 }}>
          <SectionLabel>Account</SectionLabel>
          <ListCard>
            <Row icon="gauge" iconTone="ok" title="Account limits" subtitle="Tier 3 · full access" onPress={() => {}} />
            <Row icon="receipt" iconTone="info" title="Transactions" subtitle="Payments and receipts" onPress={() => {}} last />
          </ListCard>
        </View>

        <Button label="Edit profile" variant="outline" icon="pencil" onPress={() => router.push("/edit-profile" as Href)} style={{ marginTop: 18 }} />
      </ScrollView>
    </Screen>
  );
}

function Prow({ k, v, first }: { k: string; v: string; first?: boolean }) {
  const { colors: c } = useTheme();
  return (
    <View style={[styles.prow, !first && { borderTopWidth: 1, borderTopColor: c.line }]}>
      <Muted style={{ fontSize: 12 }}>{k}</Muted>
      <Body style={{ fontFamily: font.bodySemi, fontSize: 12, color: c.ink }}>{v}</Body>
    </View>
  );
}
function Chip({ label, accent }: { label: string; accent?: boolean }) {
  const { colors: c } = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: accent ? c.primary : c.card, borderColor: accent ? c.primary : c.cardline }]}>
      <Body style={{ fontFamily: font.bodySemi, fontSize: 11, color: accent ? "#fff" : c.ink2 }}>{label}</Body>
    </View>
  );
}

const styles = StyleSheet.create({
  topbar: { paddingHorizontal: 14, paddingTop: 2 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  scroll: { paddingHorizontal: 18, paddingBottom: 28 },
  phead: { alignItems: "center", paddingVertical: 8, marginBottom: 6 },
  chips: { flexDirection: "row", gap: 7, marginTop: 10 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 7 },
  prow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, paddingVertical: 12 },
});

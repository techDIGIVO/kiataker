import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { meApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { fmtNaira, fmtFrequency, fmtDate, humanStatus } from "@/lib/format";
import { useTheme } from "@/theme/theme-context";
import { font, radius, statusTone } from "@/theme/tokens";
import { Body, Card, Muted, SectionLabel, Tag, Tile, Title, ToneBubble } from "@/ui/primitives";
import { ListCard, Row } from "@/ui/list";
import { Screen, Loading, ErrorState } from "@/ui/screen";
import { Icon, type IconName } from "@/ui/icon";

export default function PropertyDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors: c } = useTheme();
  const router = useRouter();
  const q = useQuery({ queryKey: ["me", "property", id], queryFn: () => meApi.property(String(id)) });
  const p = q.data;
  const occupied = p?.tenancies.filter((t) => t.status !== "ENDED").length ?? 0;

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.topbar}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back}>
          <Icon name="chevron-left" color={c.tintInk} size={19} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Portfolio</Body>
        </Pressable>
      </View>

      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorState message={q.error instanceof ApiError ? q.error.message : "Couldn't load this property."} onRetry={() => q.refetch()} />
      ) : !p ? (
        <ErrorState message="Property not found." />
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={c.mint} />}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Title numberOfLines={2} style={{ fontSize: 19 }}>{p.address}</Title>
              <Muted style={{ marginTop: 2, fontSize: 11.5 }}>{p.reference}</Muted>
            </View>
            <Tag label={humanStatus(p.state)} tone={statusTone(p.state)} />
          </View>

          <View style={styles.chips}>
            <Chip icon="building" label={p.use} />
            {p.isUnit && p.building ? <Chip icon="building" label={p.building} /> : null}
            {p.buildingUse === "MIXED_USE" ? <Chip icon="dashboard" label="Mixed-use" /> : null}
          </View>

          <View style={styles.tiles}>
            <Tile value={p.tenancies.length} label="Tenancies" />
            <Tile value={occupied} label="Occupied" tone={occupied > 0 ? "ok" : undefined} />
            <Tile value={p.tenancies.filter((t) => t.status === "TENANT_DISPUTED").length} label="Disputed" tone={p.tenancies.some((t) => t.status === "TENANT_DISPUTED") ? "warn" : undefined} />
          </View>

          <View style={{ marginTop: 16 }}>
            <SectionLabel>Tenancies</SectionLabel>
            {p.tenancies.length === 0 ? (
              <Muted>No tenancies on this property yet.</Muted>
            ) : (
              <ListCard>
                {p.tenancies.map((t, i) => (
                  <Row key={t.id} icon="user" iconTone="info" title={t.tenant ?? "Tenant"} subtitle={`${t.rentKobo ? `${fmtNaira(t.rentKobo)}${fmtFrequency(t.frequency)}` : "Rent not set"}${t.expiryDate ? ` · to ${fmtDate(t.expiryDate)}` : ""}`} right={<Tag label={humanStatus(t.status)} tone={statusTone(t.status)} />} last={i === p.tenancies.length - 1} />
                ))}
              </ListCard>
            )}
          </View>

          {p.timeline.length > 0 ? (
            <View style={{ marginTop: 16 }}>
              <SectionLabel>Recent activity</SectionLabel>
              <ListCard>
                {p.timeline.map((e, i) => (
                  <Row key={e.id} icon="receipt" iconTone="muted" title={e.summary} subtitle={fmtDate(e.at)} last={i === p.timeline.length - 1} />
                ))}
              </ListCard>
            </View>
          ) : null}
        </ScrollView>
      )}
    </Screen>
  );
}

function Chip({ icon, label }: { icon: IconName; label: string }) {
  const { colors: c } = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: c.card, borderColor: c.cardline }]}>
      <Icon name={icon} color={c.ink3} size={13} />
      <Body style={{ fontFamily: font.bodySemi, fontSize: 11.5, color: c.ink3 }}>{label}</Body>
    </View>
  );
}

const styles = StyleSheet.create({
  topbar: { paddingHorizontal: 14, paddingTop: 2 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  scroll: { paddingHorizontal: 18, paddingBottom: 28 },
  headerRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginTop: 4 },
  chips: { flexDirection: "row", gap: 7, marginTop: 12, flexWrap: "wrap" },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 6 },
  tiles: { flexDirection: "row", gap: 8, marginTop: 14 },
});

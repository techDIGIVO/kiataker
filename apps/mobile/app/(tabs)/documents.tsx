import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { meApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { fmtDate, humanStatus } from "@/lib/format";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme-context";
import { font, statusTone } from "@/theme/tokens";
import { Body, Card, Muted, SectionLabel, Segment, Tag, ToneBubble } from "@/ui/primitives";
import { ListCard, Row } from "@/ui/list";
import { Screen, ScreenHeader, Loading, ErrorState, EmptyState } from "@/ui/screen";
import { Icon } from "@/ui/icon";

type View3 = "all" | "agreements" | "notices";

export default function Documents() {
  const { me } = useAuth();
  const { colors: c } = useTheme();
  const [view, setView] = useState<View3>("all");

  const docs = useQuery({ queryKey: ["me", "documents"], queryFn: meApi.documents });
  const notices = useQuery({ queryKey: ["me", "notices"], queryFn: meApi.notices });

  const loading = docs.isLoading || notices.isLoading;
  const error = docs.isError || notices.isError;
  const refreshing = docs.isRefetching || notices.isRefetching;
  const showDocs = view !== "notices";
  const showNotices = view !== "agreements";
  const nothing = (docs.data?.length ?? 0) === 0 && (notices.data?.length ?? 0) === 0;

  return (
    <Screen>
      <ScreenHeader title="Documents" subtitle="Agreements and notices" name={me?.displayName} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { docs.refetch(); notices.refetch(); }} tintColor={c.mint} />}>
        <Segment options={[{ key: "all", label: "All" }, { key: "agreements", label: "Agreements" }, { key: "notices", label: "Notices" }]} value={view} onChange={setView} />

        {loading ? (
          <View style={{ marginTop: 12 }}><Loading /></View>
        ) : error ? (
          <View style={{ marginTop: 12 }}><ErrorState message={docs.error instanceof ApiError ? docs.error.message : "Couldn't load your documents."} onRetry={() => { docs.refetch(); notices.refetch(); }} /></View>
        ) : nothing ? (
          <View style={{ marginTop: 12 }}><EmptyState icon="file" title="No documents yet" message="Agreements you draft and notices you serve will appear here, each with its verification seal." /></View>
        ) : (
          <View style={{ marginTop: 14 }}>
            {showDocs && (docs.data?.length ?? 0) > 0 ? (
              <>
                <SectionLabel>Agreements</SectionLabel>
                <ListCard>
                  {docs.data!.map((d, i) => (
                    <Row key={d.id} icon="file" iconTone="info" title={humanStatus(d.type)} subtitle={`Sealed · ${d.signaturesSigned}/${d.signaturesTotal} signed${d.tenancy ? ` · ${d.tenancy.split(" · ")[0]}` : ""}`} right={<Tag label={humanStatus(d.status)} tone={statusTone(d.status)} />} last={i === docs.data!.length - 1} />
                  ))}
                </ListCard>
              </>
            ) : null}
            {showNotices && (notices.data?.length ?? 0) > 0 ? (
              <View style={{ marginTop: 12 }}>
                <SectionLabel>Notices</SectionLabel>
                <ListCard>
                  {notices.data!.map((n, i) => (
                    <Row key={n.id} icon="send" iconTone="warn" title="Notice" subtitle={`${n.property ? n.property.split(" · ")[0] : ""}${n.serviceDate ? ` · served ${fmtDate(n.serviceDate)}` : ""}${n.delivery ? ` · ${n.delivery}` : ""}`} right={<Tag label={humanStatus(n.status)} tone={statusTone(n.status)} />} last={i === notices.data!.length - 1} />
                  ))}
                </ListCard>
              </View>
            ) : null}
          </View>
        )}

        <View style={{ marginTop: 16 }}>
          <SectionLabel>Verify any document</SectionLabel>
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <ToneBubble icon="shield" tone="ok" />
              <View style={{ flex: 1 }}>
                <Body style={{ fontFamily: font.heading, fontSize: 14 }}>Public verifier</Body>
                <Muted style={{ marginTop: 1, fontSize: 11.5 }}>Check authenticity by reference, anywhere.</Muted>
              </View>
              <Icon name="chevron-right" color={c.ink3} size={19} />
            </View>
          </Card>
        </View>

        <View style={[styles.note, { backgroundColor: c.tint }]}>
          <Icon name="badge" color={c.tintInk} size={16} />
          <Muted style={{ color: c.tintInk, flex: 1, fontSize: 11 }}>Delivery is reported truthfully: &quot;sent, not confirmed&quot; until the recipient confirms.</Muted>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingBottom: 170 },
  note: { flexDirection: "row", gap: 9, alignItems: "flex-start", borderRadius: 16, padding: 12, marginTop: 16 },
});

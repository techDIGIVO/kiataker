import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { actionsApi, authApi, type ActionTab } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { Action } from "@kiataker/contracts";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme-context";
import { font, gradient, radius, type ToneName } from "@/theme/tokens";
import { Body, Button, Card, GlassView, Heading, Hero, Muted, Segment, Tag, Tile, ToneBubble } from "@/ui/primitives";
import { Screen, Avatar, Loading, ErrorState, EmptyState } from "@/ui/screen";
import { Icon, type IconName } from "@/ui/icon";

const GRAD = gradient as unknown as [string, string, string];
const TABS: { key: ActionTab; label: string }[] = [
  { key: "act", label: "Act now" },
  { key: "upcoming", label: "Upcoming" },
  { key: "waiting", label: "Waiting" },
];

export default function Decisions() {
  const { me } = useAuth();
  const { colors: c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState<ActionTab>("act");

  const summary = useQuery({ queryKey: ["actions", "summary"], queryFn: actionsApi.summary });
  const list = useQuery({ queryKey: ["actions", "list", tab], queryFn: () => actionsApi.list(tab) });
  const agreements = useQuery({ queryKey: ["agreements"], queryFn: authApi.agreements });
  const pendingTerms = (agreements.data ?? []).filter((a) => !a.acceptedAt);
  const ack = useMutation({ mutationFn: (id: string) => actionsApi.acknowledge(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["actions"] }) });

  const refreshing = summary.isRefetching || list.isRefetching;
  const act = summary.data?.act ?? 0;

  return (
    <Screen>
      <View style={styles.appbar}>
        <Avatar name={me?.displayName ?? "K"} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Muted style={{ fontSize: 11 }}>Welcome back</Muted>
          <Body style={{ fontFamily: font.headingBold, fontSize: 16, color: c.ink }} numberOfLines={1}>
            {(me?.displayName ?? "Landlord").split(" ")[0]}
          </Body>
        </View>
        <GlassView radius={15} style={styles.iconbtn}>
          <Icon name="bell" color={c.ink} size={19} />
        </GlassView>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { summary.refetch(); list.refetch(); }} tintColor={c.mint} />}
      >
        {pendingTerms.length > 0 ? (
          <Pressable onPress={() => router.push("/accept-terms" as Href)} style={[styles.termsBanner, { backgroundColor: c.tint }]}>
            <View style={[styles.termsIcon, { backgroundColor: c.tintInk }]}>
              <Icon name="shield" color="#fff" size={18} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Body style={{ fontFamily: font.bodySemi, fontSize: 13.5, color: c.tintInk }}>
                {pendingTerms.length === 1 ? "One agreement to accept" : "Agreements to accept"}
              </Body>
              <Muted style={{ fontSize: 11.5, color: c.tintInk, opacity: 0.85, marginTop: 1 }}>
                {pendingTerms.map((p) => p.title).join(" · ")}
              </Muted>
            </View>
            <Icon name="chevron-right" color={c.tintInk} size={18} />
          </Pressable>
        ) : null}

        <Hero>
          <View style={styles.heroLbl}>
            <Icon name="zap" color="#fff" size={14} />
            <Body style={{ fontFamily: font.bodySemi, fontSize: 11, color: "#fff", opacity: 0.95 }}>Decisions today</Body>
          </View>
          <Body style={{ fontFamily: font.headingBold, fontSize: 29, lineHeight: 36, color: "#fff", marginTop: 4, letterSpacing: -0.5 }}>
            {act === 0 ? "You're all clear" : act === 1 ? "1 thing needs your decision" : `${act} things need your decision`}
          </Body>
          <Body style={{ fontSize: 11, color: "#fff", opacity: 0.88, marginTop: 2 }}>
            {act === 0 ? "Nothing waiting on you right now" : "Review each one. Nothing clears on a tap alone"}
          </Body>
          <View style={styles.hchips}>
            <HChip v={summary.data?.act ?? "–"} k="Act now" />
            <HChip v={summary.data?.upcoming ?? "–"} k="Upcoming" />
            <HChip v={summary.data?.waiting ?? "–"} k="Waiting" />
          </View>
        </Hero>

        <View style={styles.quick}>
          <Quick icon="banknote" label="Collect" grad onPress={() => router.push("/money" as Href)} />
          <Quick icon="wrench" label="Report" onPress={() => router.push("/report" as Href)} />
          <Quick icon="receipt" label="Statement" onPress={() => router.push("/money" as Href)} />
          <Quick icon="folder" label="Docs" onPress={() => router.push("/documents" as Href)} />
        </View>

        <View style={{ marginTop: 6, marginBottom: 2 }}>
          <Segment options={TABS} value={tab} onChange={setTab} />
        </View>

        {list.isLoading ? (
          <Loading />
        ) : list.isError ? (
          <ErrorState message={list.error instanceof ApiError ? list.error.message : "Check your connection and try again."} onRetry={() => list.refetch()} />
        ) : !list.data || list.data.items.length === 0 ? (
          <EmptyState icon="check-done" title="You're all clear" message={`No ${TABS.find((t) => t.key === tab)?.label.toLowerCase()} items right now.`} />
        ) : (
          <View style={{ gap: 12, marginTop: 8 }}>
            {list.data.items.map((a) => (
              <ActionCard key={a.id} action={a} showAck={tab === "act"} onAck={() => ack.mutate(a.id)} acking={ack.isPending && ack.variables === a.id} />
            ))}
            <View style={[styles.note, { backgroundColor: c.tint }]}>
              <Icon name="info" color={c.tintInk} size={16} />
              <Muted style={{ color: c.tintInk, flex: 1, fontSize: 11 }}>
                An item clears when the real event happens (a payment lands, a tenant confirms), never just a tap.
              </Muted>
            </View>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

function HChip({ v, k }: { v: string | number; k: string }) {
  return (
    <View style={styles.hchip}>
      <Body style={{ fontFamily: font.headingBold, fontSize: 16, color: "#fff" }}>{v}</Body>
      <Body style={{ fontSize: 10, color: "#fff", opacity: 0.88, fontWeight: "600", marginTop: 1 }}>{k}</Body>
    </View>
  );
}

function Quick({ icon, label, grad, onPress }: { icon: IconName; label: string; grad?: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable onPress={onPress} style={styles.q}>
      {grad ? (
        <LinearGradient colors={GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.qb}>
          <Icon name={icon} color="#fff" size={23} />
        </LinearGradient>
      ) : (
        <GlassView radius={20} style={styles.qb}>
          <Icon name={icon} color={c.tintInk} size={23} />
        </GlassView>
      )}
      <Muted style={{ fontSize: 10.5, color: c.ink2, fontWeight: "600" }}>{label}</Muted>
    </Pressable>
  );
}

function ActionCard({ action, showAck, onAck, acking }: { action: Action; showAck: boolean; onAck: () => void; acking: boolean }) {
  const router = useRouter();
  const look = iconFor(action.type, action.priority);
  const acknowledged = action.status.toUpperCase() === "ACKNOWLEDGED";
  const secure = action.riskClass === "secure";

  // ACT-14: the Review button opens the record that holds the decision.
  const target: Href | null =
    action.deepLink?.startsWith("/property/") ? (action.deepLink as Href)
    : action.propertyScope ? (`/property/${action.propertyScope}` as Href)
    : null;
  const onReview = () => { if (target) router.push(target); };

  return (
    <Card>
      <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
        <ToneBubble icon={look.icon} tone={look.tone} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Heading numberOfLines={2} style={{ fontSize: 14 }}>{action.title}</Heading>
          {action.dueTime ? <Muted style={{ marginTop: 3, fontSize: 11.5 }}>{humanDue(action.dueTime)}</Muted> : null}
          <View style={styles.cardTags}>
            <Tag label={action.priority} tone={priorityTone(action.priority)} />
            {secure ? <Tag label="Secure approval" tone="info" /> : null}
            {acknowledged ? <Tag label="Acknowledged" tone="info" /> : null}
          </View>
          <View style={styles.cardActions}>
            <Button label={secure ? "Review securely" : action.callToAction || "Review"} icon={secure ? "lock" : undefined} variant="outline" size="sm" onPress={onReview} disabled={!target} />
            {showAck && !acknowledged ? <Button label="Acknowledge" variant="ghost" size="sm" onPress={onAck} loading={acking} /> : null}
          </View>
        </View>
      </View>
    </Card>
  );
}

function priorityTone(p: Action["priority"]): ToneName {
  if (p === "CRITICAL" || p === "OVERDUE") return "danger";
  if (p === "URGENT" || p === "IMPORTANT") return "warn";
  return "muted";
}
function iconFor(type: string, p: Action["priority"]): { icon: IconName; tone: ToneName } {
  if (type.startsWith("rent")) return { icon: "alert", tone: "warn" };
  if (type.startsWith("tenancy")) return { icon: "message", tone: "info" };
  if (type.startsWith("notice")) return { icon: "send", tone: "warn" };
  if (type.startsWith("renewal")) return { icon: "clock", tone: "muted" };
  return { icon: "alert", tone: p === "OVERDUE" ? "danger" : "muted" };
}
function humanDue(iso: string): string {
  try {
    return `Due ${new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
  } catch {
    return "";
  }
}

const styles = StyleSheet.create({
  appbar: { flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 8 },
  iconbtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  scroll: { paddingHorizontal: 18, paddingBottom: 110 },
  heroLbl: { flexDirection: "row", alignItems: "center", gap: 7 },
  hchips: { flexDirection: "row", gap: 8, marginTop: 15 },
  hchip: { flex: 1, backgroundColor: "rgba(255,255,255,0.17)", borderWidth: 1, borderColor: "rgba(255,255,255,0.22)", borderRadius: 15, paddingVertical: 9, paddingHorizontal: 10 },
  quick: { flexDirection: "row", justifyContent: "space-between", gap: 6, marginTop: 14 },
  q: { flex: 1, alignItems: "center", gap: 8 },
  qb: { width: 56, height: 56, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  cardTags: { flexDirection: "row", gap: 6, marginTop: 8, flexWrap: "wrap" },
  cardActions: { flexDirection: "row", gap: 8, marginTop: 11, flexWrap: "wrap" },
  note: { flexDirection: "row", gap: 9, alignItems: "flex-start", borderRadius: 16, padding: 12, marginTop: 4 },
  termsBanner: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 18, padding: 13, marginBottom: 12 },
  termsIcon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});

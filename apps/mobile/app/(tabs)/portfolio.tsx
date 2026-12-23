import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import type { MeProperty } from "@kiataker/contracts";
import { meApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { fmtNaira, fmtFrequency, humanStatus } from "@/lib/format";
import { useAuth } from "@/lib/auth/auth-context";
import { useOutbox } from "@/lib/offline/outbox-context";
import { useTheme } from "@/theme/theme-context";
import { statusTone } from "@/theme/tokens";
import { Card, Segment, Tag, Tile, ToneBubble } from "@/ui/primitives";
import { ListCard, Row } from "@/ui/list";
import { Screen, ScreenHeader, Loading, ErrorState, EmptyState } from "@/ui/screen";
import { Body, Muted } from "@/ui/primitives";
import { Icon } from "@/ui/icon";

export default function Portfolio() {
  const { me } = useAuth();
  const { pending } = useOutbox();
  const { colors: c } = useTheme();
  const router = useRouter();
  const [view, setView] = useState<"properties" | "tenancies">("properties");

  const props = useQuery({ queryKey: ["me", "properties"], queryFn: meApi.properties });
  const tens = useQuery({ queryKey: ["me", "tenancies"], queryFn: meApi.tenancies });

  const managed = props.data?.filter((p) => p.state === "MANAGED").length ?? 0;
  const tenancyCount = props.data?.reduce((n, p) => n + p.tenancies, 0) ?? 0;
  const overdue = props.data?.reduce((n, p) => n + p.overdue, 0) ?? 0;
  const refreshing = props.isRefetching || tens.isRefetching;

  return (
    <Screen>
      <ScreenHeader title="Portfolio" subtitle={subtitle(props.data)} name={me?.displayName} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { props.refetch(); tens.refetch(); }} tintColor={c.mint} />}>
        <View style={styles.tiles}>
          <Tile value={props.data ? managed : "–"} label="Managed" tone="ok" />
          <Tile value={props.data ? tenancyCount : "–"} label="Tenancies" />
          <Tile value={props.data ? overdue : "–"} label="Overdue" tone={overdue > 0 ? "warn" : undefined} />
        </View>

        {pending.length > 0 ? (
          <View style={[styles.banner, { backgroundColor: c.warnBg }]}>
            <Icon name="clock" color={c.warn} size={16} />
            <Muted style={{ color: c.warn, flex: 1 }}>{pending.length} report{pending.length === 1 ? "" : "s"} waiting to sync.</Muted>
          </View>
        ) : null}

        <View style={{ marginVertical: 12 }}>
          <Segment
            options={[
              { key: "properties", label: "Properties" },
              { key: "tenancies", label: "Tenancies" },
            ]}
            value={view}
            onChange={setView}
          />
        </View>

        {view === "properties" ? (
          props.isLoading ? <Loading /> : props.isError ? <ErrorState message={errText(props.error)} onRetry={() => props.refetch()} /> : !props.data || props.data.length === 0 ? (
            <EmptyState icon="building" title="No properties yet" message="Properties you add with Kiana, on WhatsApp or in the website chat, appear here." />
          ) : (
            <ListCard>
              {props.data.map((p, i) => (
                <Row key={p.id} icon={p.isUnit ? "dashboard" : "building"} iconTone={p.overdue > 0 ? "warn" : "ok"} title={p.address}
                  subtitle={`${p.use} · ${p.tenancies} ${p.tenancies === 1 ? "tenancy" : "tenancies"}${p.overdue > 0 ? ` · ${p.overdue} overdue` : ""}`}
                  right={<Tag label={humanStatus(p.state)} tone={statusTone(p.state)} />} onPress={() => router.push(`/property/${p.id}` as Href)} last={i === props.data!.length - 1} />
              ))}
            </ListCard>
          )
        ) : tens.isLoading ? <Loading /> : tens.isError ? <ErrorState message={errText(tens.error)} onRetry={() => tens.refetch()} /> : !tens.data || tens.data.length === 0 ? (
          <EmptyState icon="user" title="No tenancies yet" message="Tenancies you record will appear here." />
        ) : (
          <ListCard>
            {tens.data.map((t, i) => {
              const unconfirmed = t.rentConfirmation === "not_confirmed";
              return (
                <Row key={t.id} icon="user" iconTone="info" title={t.tenant ?? "Tenant"} subtitle={`${t.property}${t.rentKobo ? ` · ${fmtNaira(t.rentKobo)}${fmtFrequency(t.frequency)}` : ""}`}
                  right={unconfirmed ? <Tag label="Rent not confirmed" tone="muted" /> : <Tag label={humanStatus(t.status)} tone={statusTone(t.status)} />}
                  last={i === tens.data!.length - 1} />
              );
            })}
          </ListCard>
        )}

        <Pressable onPress={() => router.push("/report" as Href)} style={{ marginTop: 14 }}>
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <ToneBubble icon="wrench" tone="warn" />
              <View style={{ flex: 1 }}>
                <Body style={{ fontFamily: "Outfit_600SemiBold", fontSize: 14 }}>Report a problem</Body>
                <Muted style={{ marginTop: 1, fontSize: 11.5 }}>Log a maintenance issue. Works offline.</Muted>
              </View>
              <Icon name="chevron-right" color={c.ink3} size={19} />
            </View>
          </Card>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

function subtitle(props?: MeProperty[]): string | undefined {
  if (!props) return undefined;
  const t = props.reduce((n, p) => n + p.tenancies, 0);
  return `${props.length} ${props.length === 1 ? "property" : "properties"} · ${t} ${t === 1 ? "tenancy" : "tenancies"}`;
}
function errText(e: unknown): string {
  return e instanceof ApiError ? e.message : "Check your connection and try again.";
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingBottom: 170 },
  tiles: { flexDirection: "row", gap: 8, marginTop: 8 },
  banner: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 14, padding: 11, marginTop: 12 },
});

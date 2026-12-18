import { useState } from "react";
import { Linking, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useQuery, useMutation } from "@tanstack/react-query";
import type { StatementRow } from "@kiataker/contracts";
import { meApi, paymentsApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { fmtNaira, fmtNairaShort, humanStatus } from "@/lib/format";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme-context";
import { font, statusTone } from "@/theme/tokens";
import { Body, Button, Hero, Muted, SectionLabel, Tag } from "@/ui/primitives";
import { ListCard, Row } from "@/ui/list";
import { Screen, ScreenHeader, Loading, ErrorState, EmptyState } from "@/ui/screen";
import { Icon } from "@/ui/icon";

export default function Money() {
  const { me } = useAuth();
  const { colors: c } = useTheme();
  const q = useQuery({ queryKey: ["me", "statement"], queryFn: meApi.statement });
  const [payLink, setPayLink] = useState<string | null>(null);

  const checkout = useMutation({
    mutationFn: (tenancyId: string) => paymentsApi.checkout(tenancyId),
    onSuccess: (res) => {
      setPayLink(res.authorizationUrl);
      Linking.openURL(res.authorizationUrl).catch(() => {});
    },
  });

  const s = q.data;
  const outstanding = s ? safeBig(s.totals.outstandingKobo) : 0n;
  const firstOutstanding = s?.tenancies.find((r) => safeBig(r.outstandingKobo) > 0n);

  return (
    <Screen>
      <ScreenHeader title="Statement" subtitle="This year to date" name={me?.displayName} />
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorState message={q.error instanceof ApiError ? q.error.message : "Couldn't load your statement."} onRetry={() => q.refetch()} />
      ) : !s ? (
        <EmptyState icon="wallet" title="No statement yet" message="Once you have tenancies and rent charges, your statement appears here." />
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={c.mint} />}>
          <Hero>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
              <Icon name="piggy" color="#fff" size={14} />
              <Body style={{ fontFamily: font.bodySemi, fontSize: 11, color: "#fff", opacity: 0.95 }}>Net to you, after fees</Body>
            </View>
            <Body style={{ fontFamily: font.headingBold, fontSize: 29, lineHeight: 36, color: "#fff", marginTop: 4 }}>{fmtNaira(s.totals.netToLandlordKobo)}</Body>
            <Body style={{ fontSize: 11, color: "#fff", opacity: 0.88, marginTop: 3 }}>Kiataker never holds your money. Tenants pay you direct.</Body>
          </Hero>

          <View style={styles.tiles}>
            <MoneyTile label="Charged" value={fmtNairaShort(s.totals.chargedKobo)} />
            <MoneyTile label="Collected" value={fmtNairaShort(s.totals.collectedKobo)} tone="ok" />
            <MoneyTile label="Outstanding" value={fmtNairaShort(s.totals.outstandingKobo)} tone={outstanding > 0n ? "warn" : undefined} />
          </View>

          <View style={{ marginTop: 16 }}>
            <SectionLabel>By property</SectionLabel>
            {s.tenancies.length === 0 ? (
              <Muted>No charges yet.</Muted>
            ) : (
              <ListCard>
                {s.tenancies.map((r, i) => {
                  const unconfirmed = r.rentConfirmation === "not_confirmed";
                  const out = safeBig(r.outstandingKobo);
                  return (
                    <Row
                      key={r.tenancyId}
                      icon={unconfirmed ? "clock" : out > 0n ? "alert" : "check-circle"}
                      iconTone={unconfirmed ? "muted" : out > 0n ? "warn" : "ok"}
                      title={r.tenant ?? "Tenancy"}
                      subtitle={r.property}
                      right={<RightAmount row={r} />}
                      last={i === s.tenancies.length - 1}
                    />
                  );
                })}
              </ListCard>
            )}
            {s.totals.tenanciesNotConfirmed > 0 ? (
              <View style={[styles.note, { backgroundColor: c.card, borderColor: c.cardline }]}>
                <Icon name="clock" color={c.ink3} size={16} />
                <Muted style={{ flex: 1, fontSize: 11.5 }}>
                  Rent for the current period isn&apos;t confirmed on {s.totals.tenanciesNotConfirmed}{" "}
                  {s.totals.tenanciesNotConfirmed === 1 ? "tenancy" : "tenancies"} yet. We ask once. Until then it isn&apos;t counted as due or overdue.
                </Muted>
              </View>
            ) : null}
          </View>

          {outstanding > 0n && firstOutstanding ? (
            <>
              <Button label={`Collect overdue rent · ${fmtNaira(s.totals.outstandingKobo)}`} icon="zap" onPress={() => checkout.mutate(firstOutstanding.tenancyId)} loading={checkout.isPending} style={{ marginTop: 16 }} />
              {checkout.isError ? (
                <Body style={{ color: c.danger, textAlign: "center", marginTop: 8, fontSize: 13 }}>{checkout.error instanceof ApiError ? checkout.error.message : "Couldn't raise the checkout."}</Body>
              ) : (
                <Muted style={{ textAlign: "center", marginTop: 8, fontSize: 11 }}>Opens a secure hosted checkout you forward to the tenant.</Muted>
              )}
              {payLink ? (
                <View style={[styles.linkCard, { backgroundColor: c.tint }]}>
                  <Icon name="link" color={c.tintInk} size={17} />
                  <View style={{ flex: 1 }}>
                    <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Pay link ready</Body>
                    <Muted numberOfLines={1} style={{ color: c.tintInk }}>{payLink}</Muted>
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <View style={[styles.allPaid, { backgroundColor: c.tint }]}>
              <Icon name="check-done" color={c.tintInk} size={18} />
              <Muted style={{ color: c.tintInk }}>No rent outstanding right now.</Muted>
            </View>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

function RightAmount({ row }: { row: StatementRow }) {
  const { colors: c } = useTheme();
  if (row.rentConfirmation === "not_confirmed") {
    return <Tag label="Not confirmed" tone="muted" />;
  }
  const out = safeBig(row.outstandingKobo);
  return (
    <View style={{ alignItems: "flex-end" }}>
      <Body style={{ fontFamily: font.headingBold, fontSize: 13, color: out > 0n ? c.danger : c.ink3 }}>{fmtNaira(out > 0n ? row.outstandingKobo : row.netToLandlordKobo)}</Body>
      {out > 0n ? <Tag label={humanStatus(row.status)} tone={statusTone(row.status)} /> : <Tag label="Collected" tone="ok" />}
    </View>
  );
}

function MoneyTile({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" }) {
  const { colors: c } = useTheme();
  const bg = tone === "ok" ? c.tint : tone === "warn" ? c.warnBg : c.card;
  const fg = tone === "ok" ? c.tintInk : tone === "warn" ? c.warn : c.ink;
  return (
    <View style={{ flex: 1, borderRadius: 18, padding: 12, backgroundColor: bg, borderWidth: 1, borderColor: c.cardline }}>
      <Body style={{ fontFamily: font.headingBold, fontSize: 17, color: fg }}>{value}</Body>
      <Body style={{ fontFamily: font.bodySemi, fontSize: 10.5, color: c.ink2, marginTop: 3 }}>{label}</Body>
    </View>
  );
}

function safeBig(s: string): bigint {
  try {
    return BigInt(s || "0");
  } catch {
    return 0n;
  }
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingBottom: 110 },
  tiles: { flexDirection: "row", gap: 8, marginTop: 12 },
  linkCard: { flexDirection: "row", gap: 9, alignItems: "center", borderRadius: 14, padding: 12, marginTop: 12 },
  note: { flexDirection: "row", gap: 9, alignItems: "flex-start", borderRadius: 14, padding: 12, marginTop: 10, borderWidth: 1 },
  allPaid: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderRadius: 14, padding: 13, marginTop: 16 },
});

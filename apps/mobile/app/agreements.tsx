import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import type { AcceptedAgreement } from "@kiataker/contracts";
import { meApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { useTheme } from "@/theme/theme-context";
import { font } from "@/theme/tokens";
import { Body, Card, Display, Heading, Muted, SectionLabel } from "@/ui/primitives";
import { ListCard, Row } from "@/ui/list";
import { Screen, Loading, ErrorState, EmptyState } from "@/ui/screen";
import { Icon } from "@/ui/icon";

/** What an acceptance covers, in one line: the unit and address, and the tenants for a Mandate. */
function covers(a: AcceptedAgreement): string {
  if (a.covers.length > 0) return `Covers ${a.covers.length === 1 ? "1 record" : `${a.covers.length} records`}`;
  const where = [a.unit, a.address].filter(Boolean).join(", ");
  return a.tenants.length ? `${where} · ${a.tenants.join(", ")}` : where;
}

/**
 * Information: the Terms of Use and Realty Mandates on record (ACC-02). Each is accepted in its flow,
 * for one property, tenancy or letting, never at sign-up; here they are read-only, with the
 * Acceptance Record and the full text accepted.
 */
export default function Agreements() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const q = useQuery({ queryKey: ["me", "agreements"], queryFn: meApi.agreements });
  const [open, setOpen] = useState<AcceptedAgreement | null>(null);

  const back = () => (open ? setOpen(null) : router.back());

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.topbar}>
        <Pressable onPress={back} hitSlop={10} style={styles.back} accessibilityRole="button">
          <Icon name="chevron-left" color={c.tintInk} size={19} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>{open ? "Agreements" : "Account"}</Body>
        </Pressable>
      </View>
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorState message={q.error instanceof ApiError ? q.error.message : "Check your connection and try again."} onRetry={() => q.refetch()} />
      ) : open ? (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <Display style={{ fontSize: 21 }}>{open.title}</Display>
          <Muted style={{ marginTop: 4, fontSize: 12 }}>Version {open.version} · {open.company}</Muted>

          <View style={{ marginTop: 16 }}><SectionLabel>Acceptance Record</SectionLabel></View>
          <Card>
            <Line k="Accepted" v={open.dated ?? new Date(open.acceptedAt).toLocaleString()} />
            <Line k="Where" v={open.channel} />
            {open.address ? <Line k="Address" v={[open.unit, open.address].filter(Boolean).join(", ")} /> : null}
            {open.tenants.length ? <Line k="Tenants" v={open.tenants.join(", ")} /> : null}
            {open.covers.map((x, i) => (
              <Line key={i} k={i === 0 ? "Covers" : ""} v={[x.unit, x.address].filter(Boolean).join(", ") + (x.tenants?.length ? ` (${x.tenants.join(", ")})` : "")} />
            ))}
          </Card>

          {open.privacy ? (
            <View style={{ marginTop: 16 }}>
              <SectionLabel>Your privacy</SectionLabel>
              <Card><Body style={styles.text}>{open.privacy}</Body></Card>
            </View>
          ) : null}

          <View style={{ marginTop: 16 }}><SectionLabel>The full text</SectionLabel></View>
          <Card>
            <Body style={styles.text}>{open.preamble.replace(/\*\*/g, "").replace(/^#+\s*/gm, "")}</Body>
            {open.sections.map((s) => (
              <View key={s.heading} style={{ marginTop: 14 }}>
                <Heading style={{ fontSize: 14 }}>{s.heading}</Heading>
                <Body style={[styles.text, { marginTop: 4 }]}>{s.body.replace(/\*\*/g, "").replace(/^#+\s*/gm, "")}</Body>
              </View>
            ))}
          </Card>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <Display style={{ fontSize: 22 }}>Agreements</Display>
          <Muted style={{ marginTop: 4, fontSize: 12.5 }}>
            Kiataker&apos;s Terms of Use are accepted for each property you add, and the Kiataker Realty Mandate for each tenancy. Your copies are here.
          </Muted>
          {(q.data ?? []).length === 0 ? (
            <EmptyState icon="file" title="Nothing accepted yet" message="When you add a property or record a tenancy with Kiana, what you accept appears here." />
          ) : (
            <View style={{ marginTop: 16 }}>
              <ListCard>
                {q.data!.map((a, i) => (
                  <Row
                    key={a.id}
                    icon={a.kind === "TERMS_OF_USE" ? "shield" : "file"}
                    iconTone="info"
                    title={a.title}
                    subtitle={`${covers(a)} · ${new Date(a.acceptedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`}
                    onPress={() => setOpen(a)}
                    last={i === q.data!.length - 1}
                  />
                ))}
              </ListCard>
            </View>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  const { colors: c } = useTheme();
  return (
    <View style={styles.line}>
      <Muted style={{ width: 82, fontSize: 12 }}>{k}</Muted>
      <Body style={{ flex: 1, fontSize: 13, color: c.ink }}>{v}</Body>
    </View>
  );
}

const styles = StyleSheet.create({
  topbar: { paddingHorizontal: 18, paddingTop: 4, paddingBottom: 6 },
  back: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" },
  scroll: { paddingHorizontal: 18, paddingBottom: 60 },
  text: { fontSize: 13, lineHeight: 20 },
  line: { flexDirection: "row", gap: 10, paddingVertical: 5 },
});

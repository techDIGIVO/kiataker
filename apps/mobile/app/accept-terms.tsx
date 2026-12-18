import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { Agreement } from "@kiataker/contracts";
import { authApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme-context";
import { font, radius } from "@/theme/tokens";
import { Screen, Loading, ErrorState } from "@/ui/screen";
import { Body, Button, Display, GlassView, Muted } from "@/ui/primitives";
import { Icon } from "@/ui/icon";

const AGREEMENTS_KEY = ["agreements"] as const;

function today(): string {
  return new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export default function AcceptTerms() {
  const router = useRouter();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const { signOut } = useAuth();

  const q = useQuery({ queryKey: AGREEMENTS_KEY, queryFn: authApi.agreements });
  const panels = q.data ?? [];
  const pending = useMemo(() => panels.filter((p) => !p.acceptedAt), [panels]);
  const current = pending[0];

  const accept = useMutation({
    mutationFn: (versionIds: string[]) => authApi.acceptAgreement(versionIds),
    onSuccess: () => qc.invalidateQueries({ queryKey: AGREEMENTS_KEY }),
  });

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.isError)
    return (
      <Screen>
        <ErrorState message={q.error instanceof ApiError ? q.error.message : "Check your connection and try again."} onRetry={() => q.refetch()} />
      </Screen>
    );

  // Nothing left to accept — confirmation.
  if (!current) {
    return (
      <Screen edges={["top", "bottom"]}>
        <View style={styles.done}>
          <View style={[styles.logo, { backgroundColor: c.tint }]}>
            <Icon name="check" color={c.tintInk} size={30} />
          </View>
          <Display style={{ fontSize: 22, marginTop: 16, textAlign: "center" }}>You&apos;re all set</Display>
          <Muted style={{ marginTop: 6, fontSize: 13, textAlign: "center" }}>
            Your agreements are on record. Your copies are saved in Information.
          </Muted>
          <View style={{ width: "100%", marginTop: 22, gap: 10 }}>
            {panels.map((p) => (
              <View key={p.reference} style={[styles.doneRow, { backgroundColor: c.tint }]}>
                <Icon name="check" color={c.tintInk} size={16} />
                <Muted style={{ color: c.tintInk, flex: 1, fontSize: 12 }}>
                  {p.title} ({p.reference}){p.acceptedAt ? `, accepted ${new Date(p.acceptedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : ""}
                </Muted>
              </View>
            ))}
          </View>
          <Button label="Done" icon="arrow-right" onPress={() => router.replace("/(tabs)")} style={{ marginTop: 22, alignSelf: "stretch" }} />
        </View>
      </Screen>
    );
  }

  return (
    <Panel
      key={current.reference}
      panel={current}
      remaining={pending.length}
      busy={accept.isPending}
      onAccept={() => accept.mutate(current.versionIds)}
      onNotNow={() => router.replace("/(tabs)")}
      onUnder18={() => {
        Alert.alert(
          "You must be 18 or over",
          "Kiataker is only for adults aged 18 and over. We can't set up management for you.",
          [{ text: "OK", onPress: () => signOut() }],
        );
      }}
    />
  );
}

function Panel({
  panel,
  remaining,
  busy,
  onAccept,
  onNotNow,
  onUnder18,
}: {
  panel: Agreement;
  remaining: number;
  busy: boolean;
  onAccept: () => void;
  onNotNow: () => void;
  onUnder18: () => void;
}) {
  const { colors: c } = useTheme();
  const [agreed, setAgreed] = useState(false);
  const [reading, setReading] = useState(false);

  // Reset local state whenever the panel changes.
  useEffect(() => {
    setAgreed(false);
    setReading(false);
  }, [panel.reference]);

  if (reading) {
    return (
      <Screen edges={["top", "bottom"]}>
        <View style={styles.back}>
          <Pressable onPress={() => setReading(false)} hitSlop={10} style={styles.backBtn}>
            <Icon name="chevron-left" color={c.tintInk} size={19} />
            <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Back</Body>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.readScroll} showsVerticalScrollIndicator={false}>
          <Display style={{ fontSize: 20 }}>{panel.title}</Display>
          <Muted style={{ fontSize: 11.5, marginTop: 3 }}>{panel.reference} · v{panel.version}</Muted>
          {panel.sections.map((s, i) => (
            <View key={i} style={{ marginTop: 18 }}>
              <Body style={{ fontFamily: font.headingBold, fontSize: 14, color: c.ink }}>{s.heading}</Body>
              <Muted style={{ fontSize: 13, lineHeight: 20, marginTop: 5 }}>{s.body}</Muted>
            </View>
          ))}
          <Muted style={{ fontSize: 11, marginTop: 22, fontStyle: "italic" }}>
            Reading the full document is optional. You can accept from the previous screen whenever you&apos;re ready.
          </Muted>
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen edges={["top", "bottom"]}>
      {/* Panel over the content (ACC-S3) */}
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {remaining > 1 ? (
          <Muted style={{ fontSize: 11, marginBottom: 8 }}>Step {panel.key === "TERMS" ? 1 : 2} of {remaining === 2 ? 2 : remaining}</Muted>
        ) : null}
        <Display style={{ fontSize: 23 }}>{panel.title}</Display>
        <Muted style={{ fontSize: 11.5, marginTop: 4 }}>{panel.reference} · v{panel.version}</Muted>

        <Body style={{ fontSize: 14, lineHeight: 21, color: c.ink2, marginTop: 16 }}>{panel.summary}</Body>

        <Pressable onPress={() => setReading(true)} hitSlop={8} style={styles.readLink}>
          <Icon name="link" color={c.tintInk} size={16} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Read the full {panel.title}</Body>
        </Pressable>

        {panel.privacySummary ? (
          <GlassView radius={radius.field} style={styles.privacy}>
            <Body style={{ fontFamily: font.bodySemi, fontSize: 12, color: c.ink }}>Your privacy</Body>
            <Muted style={{ fontSize: 12, lineHeight: 18, marginTop: 4 }}>{panel.privacySummary}</Muted>
          </GlassView>
        ) : null}

        <Pressable onPress={() => setAgreed((v) => !v)} style={styles.tickRow}>
          <View style={[styles.tick, { borderColor: agreed ? c.tintInk : c.ink3, backgroundColor: agreed ? c.tintInk : "transparent" }]}>
            {agreed ? <Icon name="check" color="#fff" size={14} /> : null}
          </View>
          <Body style={{ flex: 1, fontSize: 14, color: c.ink }}>{panel.minAgeConfirmation}</Body>
        </Pressable>

        <View style={styles.links}>
          <Pressable onPress={onNotNow} hitSlop={8}>
            <Body style={{ color: c.ink3, fontFamily: font.bodySemi, fontSize: 13 }}>Not now</Body>
          </Pressable>
          <Pressable onPress={onUnder18} hitSlop={8}>
            <Body style={{ color: c.ink3, fontFamily: font.bodySemi, fontSize: 13 }}>I&apos;m under 18</Body>
          </Pressable>
        </View>
      </ScrollView>

      {/* Accept pinned at the bottom (ACC-S3) */}
      <View style={styles.footer}>
        <Button label={`Accept ${panel.title}`} icon="check" onPress={onAccept} loading={busy} disabled={!agreed} style={{ alignSelf: "stretch" }} />
        <Muted style={{ fontSize: 11, textAlign: "center", marginTop: 8 }}>One tap records your acceptance. We&apos;ll confirm it on {today()}.</Muted>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 20 },
  readScroll: { paddingHorizontal: 22, paddingBottom: 40 },
  back: { paddingHorizontal: 16, paddingTop: 4 },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  readLink: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 14 },
  privacy: { padding: 14, marginTop: 20 },
  tickRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 22 },
  tick: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  links: { flexDirection: "row", justifyContent: "space-between", marginTop: 22 },
  footer: { paddingHorizontal: 22, paddingBottom: 10, paddingTop: 10 },
  done: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  logo: { width: 66, height: 66, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  doneRow: { flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 14, padding: 12 },
});

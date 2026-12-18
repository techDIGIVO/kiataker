import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { meApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type { MeSession } from "@kiataker/contracts";
import { useTheme } from "@/theme/theme-context";
import { font } from "@/theme/tokens";
import { Screen, Loading, ErrorState, EmptyState } from "@/ui/screen";
import { Body, Button, Card, Muted, SectionLabel, Tag } from "@/ui/primitives";
import { Icon } from "@/ui/icon";

export default function Devices() {
  const { colors: c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();

  const sessions = useQuery({ queryKey: ["me", "sessions"], queryFn: meApi.sessions });
  const revoke = useMutation({
    mutationFn: (id: string) => meApi.revokeSession(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "sessions"] }),
  });

  const confirmRevoke = (s: MeSession) =>
    Alert.alert("Sign out this device?", `${s.label} will stop working within seconds.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => revoke.mutate(s.id) },
    ]);

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.topbar}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back}>
          <Icon name="chevron-left" color={c.tintInk} size={19} />
          <Body style={{ fontFamily: font.bodySemi, fontSize: 13, color: c.tintInk }}>Account</Body>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Body style={{ fontFamily: font.headingBold, fontSize: 22, lineHeight: 28, color: c.ink }}>Devices</Body>
        <Muted style={{ marginTop: 4, fontSize: 12.5 }}>
          Where you&apos;re signed in. Sign out any device you don&apos;t recognise. It stops within seconds.
        </Muted>

        <View style={{ marginTop: 18 }}>
          <SectionLabel>Signed in</SectionLabel>
          {sessions.isLoading ? (
            <Loading />
          ) : sessions.isError ? (
            <ErrorState
              message={sessions.error instanceof ApiError ? sessions.error.message : "Check your connection and try again."}
              onRetry={() => sessions.refetch()}
            />
          ) : !sessions.data || sessions.data.length === 0 ? (
            <EmptyState icon="shield" title="No active sessions" message="You&apos;re not signed in on any device." />
          ) : (
            <View style={{ gap: 10 }}>
              {sessions.data.map((s) => (
                <Card key={s.id}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <View style={[styles.bubble, { backgroundColor: c.tint }]}>
                      <Icon name="smartphone" color={c.tintInk} size={19} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <Body style={{ fontFamily: font.heading, fontSize: 14, color: c.ink }} numberOfLines={1}>
                          {s.label}
                        </Body>
                        {s.current ? <Tag label="This device" tone="ok" /> : null}
                      </View>
                      <Muted style={{ marginTop: 2, fontSize: 11.5 }}>Last active {fmtWhen(s.lastActiveAt)}</Muted>
                    </View>
                    {!s.current ? (
                      <Button
                        label="Sign out"
                        variant="outline"
                        size="sm"
                        onPress={() => confirmRevoke(s)}
                        loading={revoke.isPending && revoke.variables === s.id}
                      />
                    ) : null}
                  </View>
                </Card>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}

function fmtWhen(iso: string): string {
  try {
    const d = new Date(iso);
    const mins = Math.round((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} hr ago`;
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  } catch {
    return "recently";
  }
}

const styles = StyleSheet.create({
  topbar: { paddingHorizontal: 14, paddingTop: 2 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 6 },
  scroll: { paddingHorizontal: 18, paddingBottom: 28 },
  bubble: { width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center" },
});

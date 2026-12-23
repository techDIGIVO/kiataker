import { useState } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import type { MeDecision } from "@kiataker/contracts";
import { decisionsApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import { fmtNaira } from "@/lib/format";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme-context";
import { font, gradient, radius, type ToneName } from "@/theme/tokens";
import { Body, Button, Card, GlassView, Heading, Hero, Muted, Tag, ToneBubble } from "@/ui/primitives";
import { Screen, Avatar, Loading, ErrorState, EmptyState } from "@/ui/screen";
import { Icon, type IconName } from "@/ui/icon";

const GRAD = gradient as unknown as [string, string, string];
const DECISIONS_KEY = ["decisions"] as const;

/** The plural rule the chat uses: "1 thing needs" / "3 things need". */
const thingsNeed = (n: number) => (n === 1 ? "1 thing needs your decision" : `${n} things need your decision`);

/**
 * Decisions first (KO-RUL-05, ACT-14): the same decisions the chat shows, each with its own buttons.
 * An item clears only when it is settled, never on a tap that records nothing.
 */
export default function Decisions() {
  const { me } = useAuth();
  const { colors: c } = useTheme();
  const router = useRouter();
  const [done, setDone] = useState<string | null>(null);

  const q = useQuery({ queryKey: DECISIONS_KEY, queryFn: decisionsApi.list });
  const n = q.data?.length ?? 0;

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
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { setDone(null); q.refetch(); }} tintColor={c.mint} />}
      >
        <Hero>
          <View style={styles.heroLbl}>
            <Icon name="zap" color="#fff" size={14} />
            <Body style={{ fontFamily: font.bodySemi, fontSize: 11, color: "#fff", opacity: 0.95 }}>Your decisions</Body>
          </View>
          <Body style={{ fontFamily: font.headingBold, fontSize: 27, lineHeight: 34, color: "#fff", marginTop: 4, letterSpacing: -0.5 }}>
            {q.isLoading ? " " : n === 0 ? "All clear" : thingsNeed(n)}
          </Body>
          <Body style={{ fontSize: 11.5, color: "#fff", opacity: 0.88, marginTop: 2 }}>
            {n === 0 ? "Nothing needs your decision right now." : "Review each one below. You keep the decisions."}
          </Body>
        </Hero>

        <View style={styles.quick}>
          <Quick icon="receipt" label="Statement" grad onPress={() => router.push("/money" as Href)} />
          <Quick icon="building" label="Properties" onPress={() => router.push("/portfolio" as Href)} />
          <Quick icon="message" label="Report" onPress={() => router.push("/report" as Href)} />
          <Quick icon="folder" label="Documents" onPress={() => router.push("/documents" as Href)} />
        </View>

        <Pressable onPress={() => router.push("/kiana" as Href)} accessibilityRole="button" accessibilityLabel="Chat with Kiana" style={{ marginTop: 14 }}>
          <Card style={styles.kiana}>
            <LinearGradient colors={GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.kianaMark}>
              <Icon name="sparkles" color="#fff" size={20} />
            </LinearGradient>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Heading style={{ fontSize: 14 }}>Chat with Kiana</Heading>
              <Muted style={{ marginTop: 2 }}>Add a property, record a tenancy, or ask about your account.</Muted>
            </View>
            <Icon name="chevron-right" color={c.ink3} size={18} />
          </Card>
        </Pressable>

        {done ? (
          <View style={[styles.note, { backgroundColor: c.tint, marginTop: 14 }]}>
            <Icon name="check-circle" color={c.tintInk} size={16} />
            <Body style={{ color: c.tintInk, flex: 1, fontSize: 12.5 }}>{done}</Body>
          </View>
        ) : null}

        {q.isLoading ? (
          <Loading />
        ) : q.isError ? (
          <ErrorState message={q.error instanceof ApiError ? q.error.message : "Check your connection and try again."} onRetry={() => q.refetch()} />
        ) : n === 0 ? (
          <EmptyState icon="check-done" title="All clear" message="When something needs your decision, it appears here, and we'll let you know." />
        ) : (
          <View style={{ gap: 12, marginTop: 14 }}>
            {q.data!.map((d) => (
              <DecisionCard key={d.key} decision={d} onSettled={setDone} />
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

function Quick({ icon, label, grad, onPress }: { icon: IconName; label: string; grad?: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable onPress={onPress} style={styles.q} accessibilityRole="button" accessibilityLabel={label}>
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

/** Which answers need more before they can be recorded. */
type Step = null | "part" | "payment" | "notice";

/** "05/12/2026" → "2026-12-05"; anything else → null. */
function isoFromDayFirst(v: string): string | null {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(v);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** "1.5m", "1,500,000" or "500k" → naira. */
function nairaFrom(v: string): number | null {
  const m = /^\s*₦?\s*([\d,]+(?:\.\d+)?)\s*([kKmM])?\s*$/.exec(v);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, "")) * (m[2] ? (m[2].toLowerCase() === "m" ? 1_000_000 : 1_000) : 1);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function DecisionCard({ decision: d, onSettled }: { decision: MeDecision; onSettled: (message: string) => void }) {
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>(null);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState("");
  const [error, setError] = useState<string | null>(null);

  const settle = useMutation({
    mutationFn: (input: { choice: string; amountNaira?: number; paidOn?: string }) => decisionsApi.settle(d.key, input),
    onSuccess: (res) => {
      onSettled(res.message);
      if (res.secureUrl) Linking.openURL(res.secureUrl).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: DECISIONS_KEY });
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "That didn't go through. Try again."),
  });

  const choose = (id: string) => {
    setError(null);
    if (d.kind === "RENT_POSITION" && id === "PART") return setStep("part");
    if (d.kind === "OVERDUE_RENT" && id === "confirm_payment") return setStep("payment");
    if (d.kind === "OVERDUE_RENT" && id === "issue_notice") return setStep("notice");
    settle.mutate({ choice: id });
  };

  const submit = () => {
    setError(null);
    if (step === "notice") return settle.mutate({ choice: "issue_notice" });
    const naira = nairaFrom(amount);
    if (!naira) return setError("Type the amount in naira, for example 500,000.");
    if (step === "part") return settle.mutate({ choice: "PART", amountNaira: naira });
    const iso = isoFromDayFirst(paidOn);
    if (!iso) return setError("Type the date day first, for example 05/12/2026.");
    settle.mutate({ choice: "confirm_payment", amountNaira: naira, paidOn: iso });
  };

  const look: { icon: IconName; tone: ToneName } =
    d.kind === "OVERDUE_RENT" ? { icon: "alert", tone: "danger" } : d.kind === "WORKS_DONE" ? { icon: "wrench", tone: "info" } : { icon: "banknote", tone: "warn" };

  return (
    <Card>
      <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
        <ToneBubble icon={look.icon} tone={look.tone} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Heading numberOfLines={2} style={{ fontSize: 14 }}>{d.title}</Heading>
          <Body style={{ marginTop: 6, fontSize: 13, lineHeight: 19 }}>{d.question}</Body>
          <View style={styles.cardTags}>
            <Tag label={d.layer} tone="muted" />
            <Tag label={d.priority} tone={d.priority === "Overdue" || d.priority === "Critical" ? "danger" : d.priority === "Urgent" || d.priority === "Important" ? "warn" : "muted"} />
          </View>

          {step === null ? (
            <View style={styles.cardActions}>
              {d.options.map((o, i) => (
                <Button key={o.id} label={o.label} variant={i === 0 ? "primary" : "outline"} size="sm" onPress={() => choose(o.id)} loading={settle.isPending && settle.variables?.choice === o.id} disabled={settle.isPending} />
              ))}
            </View>
          ) : (
            <View style={{ marginTop: 11, gap: 8 }}>
              {step === "notice" ? (
                <Body style={{ fontSize: 12.5, lineHeight: 18 }}>
                  A notice costs ₦1,000, paid by you when it is issued. We prepare it, work out its dates, and send it to you to approve before it&apos;s issued.
                </Body>
              ) : (
                <>
                  <Muted style={{ fontSize: 12 }}>
                    {step === "part"
                      ? `How much has been paid for this period?${d.rentKobo ? ` The rent is ${fmtNaira(d.rentKobo)}.` : ""}`
                      : "How much did you receive, and on what date?"}
                  </Muted>
                  <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="Amount in naira, e.g. 500,000" placeholderTextColor={c.ink3} style={[styles.input, { color: c.ink, borderColor: c.cardline, backgroundColor: c.card2 }]} />
                  {step === "payment" ? (
                    <TextInput value={paidOn} onChangeText={setPaidOn} keyboardType="numbers-and-punctuation" placeholder="Date received, e.g. 05/12/2026" placeholderTextColor={c.ink3} style={[styles.input, { color: c.ink, borderColor: c.cardline, backgroundColor: c.card2 }]} />
                  ) : null}
                </>
              )}
              <View style={styles.cardActions}>
                <Button label="Confirm" size="sm" onPress={submit} loading={settle.isPending} />
                <Button label="Not now" variant="ghost" size="sm" onPress={() => { setStep(null); setError(null); }} disabled={settle.isPending} />
              </View>
            </View>
          )}
          {error ? <Body style={{ color: c.danger, marginTop: 8, fontSize: 12.5 }}>{error}</Body> : null}
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  appbar: { flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 8 },
  iconbtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  scroll: { paddingHorizontal: 18, paddingBottom: 170 },
  heroLbl: { flexDirection: "row", alignItems: "center", gap: 7 },
  quick: { flexDirection: "row", justifyContent: "space-between", gap: 6, marginTop: 14 },
  q: { flex: 1, alignItems: "center", gap: 8 },
  kiana: { flexDirection: "row", alignItems: "center", gap: 12 },
  kianaMark: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  qb: { width: 56, height: 56, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  cardTags: { flexDirection: "row", gap: 6, marginTop: 8, flexWrap: "wrap" },
  cardActions: { flexDirection: "row", gap: 8, marginTop: 11, flexWrap: "wrap" },
  note: { flexDirection: "row", gap: 9, alignItems: "flex-start", borderRadius: 16, padding: 12 },
  input: { borderWidth: 1, borderRadius: radius.field, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
});

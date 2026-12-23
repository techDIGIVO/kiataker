import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useQueryClient } from "@tanstack/react-query";
import { kianaApi, type ChatButton, type ChatInput } from "@/lib/chat/kiana";
import { channelBreak, clock, fromReply, fromThread, mine, openIndex, reviewLabel, textParts, waitingForTap, type ChatMsg } from "@/lib/chat/thread";
import { ApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";
import { useOutbox } from "@/lib/offline/outbox-context";
import { useTheme } from "@/theme/theme-context";
import { font, gradient, radius } from "@/theme/tokens";
import { Body, Heading, Muted } from "@/ui/primitives";
import { Screen } from "@/ui/screen";
import { Icon } from "@/ui/icon";
import { AcceptanceSheet, ListSheet } from "@/ui/kiana-sheets";

const GRAD = gradient as unknown as [string, string, string];
const MAX_TEXT = 1000;

/** What to say first, as if typed: Kiana understands plain words. */
const STARTERS = { signedIn: ["Menu", "Add a property", "Record a tenancy"], guest: ["Hello", "I'm a landlord", "I'm a tenant"] };

function errorNote(e: unknown): string {
  if (e instanceof ApiError && e.isOffline) return "You appear to be offline. Check your connection and try again.";
  if (e instanceof ApiError && e.status === 429) return e.message;
  if (e instanceof ApiError && e.status === 404) return "Chat with Kiana isn't available yet. Please try again later.";
  return "I couldn't reach Kiataker just now. Please try again.";
}

/**
 * Kiana, Kiataker's assistant, in the app: the same Kiana as on WhatsApp and the website. Signed
 * in, the thread is the landlord's whole conversation with her on every channel; before sign-in,
 * someone with no account can set one up here.
 */
export default function Kiana() {
  const router = useRouter();
  const qc = useQueryClient();
  const { colors: c } = useTheme();
  const { status } = useAuth();
  const { online } = useOutbox();
  const signedIn = status === "signedIn";

  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<"list" | "doc" | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    kianaApi
      .thread(signedIn)
      .then((rows) => live && setMsgs(fromThread(rows)))
      .catch(() => live && setMsgs([]))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [signedIn]);

  async function send(input: ChatInput, shown?: string) {
    if (busy) return;
    setBusy(true);
    setSheet(null);
    setMsgs((m) => [...m, mine(shown ?? input.text ?? "", new Date().toISOString())]);
    try {
      const replies = await kianaApi.send(signedIn, input);
      for (const r of replies) {
        setMsgs((m) => [...m, fromReply(r, new Date().toISOString())]);
        await new Promise((res) => setTimeout(res, 250));
      }
      // Kiana writes through the same commands as the app: show what she recorded everywhere.
      if (signedIn) void qc.invalidateQueries();
    } catch (e) {
      setMsgs((m) => [...m, { ...fromReply({ type: "text", text: errorNote(e) }, new Date().toISOString()), here: false }]);
    }
    setBusy(false);
  }

  const open = busy ? -1 : openIndex(msgs);
  const current = open >= 0 ? msgs[open]! : null;
  const choosing = !busy && waitingForTap(msgs);
  const canType = online && !choosing;
  const tap = (b: ChatButton) => void send({ replyId: b.id, text: b.title }, b.title);
  const submit = () => {
    const t = text.trim();
    if (!t || busy || !online || choosing) return;
    setText("");
    void send({ text: t });
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace(signedIn ? "/(tabs)" : "/(auth)/sign-in"));

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={[styles.header, { borderBottomColor: c.line }]}>
        <Pressable onPress={back} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back">
          <Icon name="chevron-left" color={c.ink} size={24} />
        </Pressable>
        <LinearGradient colors={GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.avatar}>
          <Icon name="sparkles" color="#fff" size={18} />
        </LinearGradient>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Heading style={{ fontSize: 15.5 }}>Kiana</Heading>
          <Muted style={{ fontSize: 11 }}>{busy ? "typing…" : "Kiataker's assistant"}</Muted>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          contentContainerStyle={styles.thread}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
        >
          {loading ? (
            <ActivityIndicator color={c.mint} style={{ marginTop: 40 }} />
          ) : msgs.length === 0 ? (
            <View style={styles.intro}>
              <LinearGradient colors={GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.introMark}>
                <Icon name="sparkles" color="#fff" size={26} />
              </LinearGradient>
              <Heading style={{ marginTop: 14, textAlign: "center" }}>Hi, I&apos;m Kiana</Heading>
              <Muted style={{ marginTop: 6, textAlign: "center" }}>
                {signedIn
                  ? "I can add a property, record a tenancy, or answer questions about your account. I remember our chats on WhatsApp too."
                  : "I'm Kiataker's assistant. I'll help you set up your account and add your first property, one step at a time."}
              </Muted>
              <View style={styles.starters}>
                {(signedIn ? STARTERS.signedIn : STARTERS.guest).map((s) => (
                  <Chip key={s} label={s} disabled={!online} onPress={() => void send({ text: s })} />
                ))}
              </View>
            </View>
          ) : (
            msgs.map((m, i) => {
              const where = channelBreak(msgs, i);
              return (
                <View key={m.key}>
                  {where ? <Muted style={styles.channel}>{where}</Muted> : null}
                  <Bubble msg={m} />
                  {i === open && current ? (
                    <View style={styles.options}>
                      {current.doc ? (
                        <Chip label={reviewLabel(current.doc)} onPress={() => setSheet("doc")} />
                      ) : current.items ? (
                        <Chip label={current.listLabel ?? "Choose one"} icon="list" onPress={() => setSheet("list")} />
                      ) : (
                        current.buttons?.map((b) => <Chip key={b.id} label={b.title} onPress={() => tap(b)} />)
                      )}
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
          {busy ? (
            <View style={[styles.bubble, styles.kiana, { backgroundColor: c.card2, borderColor: c.cardline }]}>
              <Muted>Kiana is typing…</Muted>
            </View>
          ) : null}
        </ScrollView>

        <View style={[styles.composer, { borderTopColor: c.line }]}>
          <TextInput
            style={[styles.input, { color: c.ink, backgroundColor: c.card2, borderColor: c.cardline }]}
            value={canType ? text : ""}
            onChangeText={setText}
            placeholder={!online ? "You're offline" : choosing ? "Choose an option above" : "Message Kiana"}
            placeholderTextColor={c.ink3}
            editable={canType}
            multiline
            maxLength={MAX_TEXT}
            accessibilityLabel="Message"
          />
          <Pressable onPress={submit} disabled={!canType || busy || !text.trim()} accessibilityRole="button" accessibilityLabel="Send">
            <LinearGradient colors={GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.send, { opacity: !canType || busy || !text.trim() ? 0.45 : 1 }]}>
              <Icon name="send" color="#fff" size={18} />
            </LinearGradient>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {sheet === "list" && current?.items ? (
        <ListSheet title={current.listLabel ?? "Choose one"} items={current.items} onPick={(it) => tap(it)} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === "doc" && current?.doc && current.buttons ? (
        <AcceptanceSheet doc={current.doc} buttons={current.buttons} onChoose={tap} onClose={() => setSheet(null)} />
      ) : null}
    </Screen>
  );
}

function Bubble({ msg }: { msg: ChatMsg }) {
  const { colors: c } = useTheme();
  const me = msg.side === "me";
  const ink = me ? "#fff" : c.ink;
  return (
    <View style={[styles.bubble, me ? [styles.me, { backgroundColor: c.primary }] : [styles.kiana, { backgroundColor: c.card2, borderColor: c.cardline }]]}>
      <Text style={{ fontFamily: font.body, fontSize: 14, lineHeight: 20, color: ink }}>
        {textParts(msg.text).map((p, i) =>
          p.url ? (
            <Text key={i} style={{ color: me ? "#fff" : c.tintInk, textDecorationLine: "underline" }} onPress={() => Linking.openURL(p.url!).catch(() => undefined)}>
              {p.text}
            </Text>
          ) : (
            <Text key={i} style={p.bold ? { fontFamily: font.bodySemi } : undefined}>
              {p.text}
            </Text>
          ),
        )}
      </Text>
      <Text style={[styles.time, { color: me ? "rgba(255,255,255,0.75)" : c.ink3 }]}>{clock(msg.at)}</Text>
    </View>
  );
}

function Chip({ label, icon, disabled, onPress }: { label: string; icon?: "list"; disabled?: boolean; onPress: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.chip, { borderColor: c.primary, backgroundColor: c.tint, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }]}
    >
      {icon ? <Icon name={icon} color={c.tintInk} size={15} /> : null}
      <Body style={{ color: c.tintInk, fontFamily: font.bodySemi, fontSize: 13 }}>{label}</Body>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1 },
  avatar: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  thread: { padding: 14, gap: 8, flexGrow: 1 },
  intro: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, paddingVertical: 40 },
  introMark: { width: 58, height: 58, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  starters: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 18 },
  channel: { alignSelf: "center", fontSize: 11, marginVertical: 6 },
  bubble: { maxWidth: "84%", borderRadius: 18, paddingHorizontal: 13, paddingTop: 9, paddingBottom: 6, marginVertical: 2 },
  kiana: { alignSelf: "flex-start", borderWidth: 1, borderBottomLeftRadius: 6 },
  me: { alignSelf: "flex-end", borderBottomRightRadius: 6 },
  time: { fontFamily: font.body, fontSize: 10, alignSelf: "flex-end", marginTop: 3 },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4, marginBottom: 4, maxWidth: "90%" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8, borderTopWidth: 1 },
  input: { flex: 1, maxHeight: 120, borderWidth: 1, borderRadius: radius.field, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, fontFamily: font.body, fontSize: 14.5 },
  send: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center" },
});

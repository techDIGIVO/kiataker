/**
 * The chat's two sheets: a list of options to pick from, and the acceptance screen for the Terms
 * of Use, a Realty Mandate or the letting acceptance (KO-RUL-11, KO-FW-36).
 */
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { kianaApi, type ChatButton, type ChatDoc, type ChatDocText, type ChatItem } from "@/lib/chat/kiana";
import { useTheme } from "@/theme/theme-context";
import { font, radius } from "@/theme/tokens";
import { Body, Button, Heading, Muted } from "./primitives";
import { Icon } from "./icon";

/** Pick one option from a list (more than three, or with descriptions). */
export function ListSheet({ title, items, onPick, onClose }: { title: string; items: ChatItem[]; onPick: (item: ChatItem) => void; onClose: () => void }) {
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: c.screen, borderColor: c.cardline, paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={styles.sheetHead}>
          <Heading style={{ flex: 1 }}>{title}</Heading>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
            <Icon name="close" color={c.ink2} size={22} />
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: 420 }}>
          {items.map((it, i) => (
            <Pressable
              key={it.id}
              onPress={() => onPick(it)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.option, { borderTopColor: c.line, borderTopWidth: i === 0 ? 0 : 1, opacity: pressed ? 0.6 : 1 }]}
            >
              <View style={{ flex: 1 }}>
                <Body style={{ fontFamily: font.bodySemi }}>{it.title}</Body>
                {it.description ? <Muted style={{ marginTop: 2 }}>{it.description}</Muted> : null}
              </View>
              <Icon name="chevron-right" color={c.ink3} size={18} />
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

/**
 * One screen over the chat: the summary and the accept line, a link to the full text in sections
 * with Back, the "I confirm I am 18 or over." tick, the other choices (Not now, I'm under 18) and
 * Accept. Accept works as soon as the tick is on: nothing needs scrolling, opening the full text
 * or waiting. One tap records one acceptance.
 */
export function AcceptanceSheet({ doc, buttons, onChoose, onClose }: { doc: ChatDoc; buttons: ChatButton[]; onChoose: (b: ChatButton) => void; onClose: () => void }) {
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const [full, setFull] = useState(false);
  const [text, setText] = useState<ChatDocText | null>(null);
  const [failed, setFailed] = useState(false);
  const [section, setSection] = useState<number | null>(null);
  const [adult, setAdult] = useState(false);
  const [working, setWorking] = useState(false);
  const accept = buttons.find((b) => b.id.endsWith(":accept"));
  const others = buttons.filter((b) => b !== accept);
  const sections = text
    ? [...(doc.privacy ? [{ heading: "Your privacy", body: doc.privacy }] : []), ...(text.preamble ? [{ heading: "About this document", body: text.preamble }] : []), ...text.sections]
    : [];

  const openFull = () => {
    setFull(true);
    setSection(null);
    if (!text) {
      setFailed(false);
      kianaApi.document(doc.kind).then(setText).catch(() => setFailed(true));
    }
  };
  const choose = (b: ChatButton) => {
    if (working) return;
    setWorking(true);
    onChoose(b);
  };

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.screen, paddingTop: 8 }}>
        <View style={[styles.docHead, { borderBottomColor: c.line }]}>
          {full ? (
            <Pressable onPress={() => (section === null ? setFull(false) : setSection(null))} hitSlop={10} style={styles.headSide} accessibilityRole="button" accessibilityLabel="Back">
              <Icon name="chevron-left" color={c.tintInk} size={22} />
              <Body style={{ color: c.tintInk, fontFamily: font.bodySemi }}>Back</Body>
            </Pressable>
          ) : (
            <View style={styles.headSide} />
          )}
          <Heading numberOfLines={1} style={{ flex: 1, textAlign: "center", fontSize: 15 }}>
            {full && section !== null ? sections[section]?.heading : doc.title}
          </Heading>
          <Pressable onPress={onClose} hitSlop={10} style={[styles.headSide, { alignItems: "flex-end" }]} accessibilityRole="button" accessibilityLabel="Close">
            <Icon name="close" color={c.ink2} size={22} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ padding: 18, gap: 12 }}>
          {!full ? (
            <>
              <Body style={{ fontSize: 14.5, lineHeight: 22 }}>{doc.summary}</Body>
              <Muted>{doc.acceptLine}</Muted>
              <Pressable onPress={openFull} hitSlop={6} accessibilityRole="link">
                <Body style={{ color: c.tintInk, fontFamily: font.bodySemi }}>{doc.link ?? "Read the full text"}</Body>
              </Pressable>
            </>
          ) : section === null ? (
            failed ? (
              <Body>Could not load the document. Please try again.</Body>
            ) : !text ? (
              <ActivityIndicator color={c.mint} style={{ marginTop: 24 }} />
            ) : (
              sections.map((sec, i) => (
                <Pressable key={`${sec.heading}-${i}`} onPress={() => setSection(i)} accessibilityRole="button" style={[styles.option, { borderTopColor: c.line, borderTopWidth: i === 0 ? 0 : 1 }]}>
                  <Body style={{ flex: 1, fontFamily: font.bodySemi }}>{sec.heading}</Body>
                  <Icon name="chevron-right" color={c.ink3} size={18} />
                </Pressable>
              ))
            )
          ) : (
            <Body style={{ lineHeight: 22 }}>{sections[section]?.body}</Body>
          )}
        </ScrollView>

        <View style={[styles.docFoot, { borderTopColor: c.line, paddingBottom: Math.max(insets.bottom, 16) }]}>
          <Pressable onPress={() => setAdult((v) => !v)} style={styles.tick} accessibilityRole="checkbox" accessibilityState={{ checked: adult }}>
            <Icon name={adult ? "square-check" : "square"} color={adult ? c.primary : c.ink2} size={22} />
            <Body>I confirm I am 18 or over.</Body>
          </Pressable>
          {others.length ? (
            <View style={styles.others}>
              {others.map((b) => (
                <Button key={b.id} label={b.title} variant="ghost" size="sm" disabled={working} onPress={() => choose(b)} />
              ))}
            </View>
          ) : null}
          {accept ? <Button label={working ? "Working..." : accept.title} disabled={!adult || working} onPress={() => choose(accept)} /> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderWidth: 1, paddingHorizontal: 18, paddingTop: 16 },
  sheetHead: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  option: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 13 },
  docHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1 },
  headSide: { width: 72, flexDirection: "row", alignItems: "center", gap: 2 },
  docFoot: { borderTopWidth: 1, paddingHorizontal: 18, paddingTop: 12, gap: 10 },
  tick: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  others: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
});

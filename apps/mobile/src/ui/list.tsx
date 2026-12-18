/** List primitives — a glass card of rows with a tinted icon bubble, title/subtitle and trailing content. */
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "../theme/theme-context";
import { font, radius, type ToneName } from "../theme/tokens";
import { Icon, type IconName } from "./icon";
import { Body, Card, Muted, ToneBubble } from "./primitives";

export function IconBadge({ icon, tone = "ok" }: { icon: IconName; tone?: ToneName }) {
  return <ToneBubble icon={icon} tone={tone} size={40} iconSize={20} />;
}

export function ListCard({ children }: { children: ReactNode }) {
  return <Card style={{ padding: 0 }}>{children}</Card>;
}

export function Row({
  icon,
  iconTone,
  title,
  subtitle,
  right,
  onPress,
  last,
}: {
  icon?: IconName;
  iconTone?: ToneName;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  last?: boolean;
}) {
  const { colors: c } = useTheme();
  const inner = (
    <View style={[styles.row, !last && { borderBottomWidth: 1, borderBottomColor: c.line }]}>
      {icon ? <ToneBubble icon={icon} tone={iconTone ?? "ok"} size={40} iconSize={20} /> : null}
      <View style={styles.grow}>
        <Body style={{ fontFamily: font.heading, fontSize: 13.5, color: c.ink }} numberOfLines={1}>
          {title}
        </Body>
        {subtitle ? (
          <Muted numberOfLines={1} style={{ marginTop: 2, fontSize: 11.5 }}>
            {subtitle}
          </Muted>
        ) : null}
      </View>
      {right}
      {onPress ? <Icon name="chevron-right" color={c.ink3} size={19} /> : null}
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}>
      {inner}
    </Pressable>
  ) : (
    inner
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, paddingHorizontal: 14 },
  grow: { flex: 1, minWidth: 0 },
});

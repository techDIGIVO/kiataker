/**
 * Design-system primitives — the glass/gradient/bubble kit. Everything is theme
 * aware (reads colours from useTheme) so Light / Dark / System switch live.
 */
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../theme/theme-context";
import { font, gradient, radius, tones, type ToneName } from "../theme/tokens";
import { Icon, type IconName } from "./icon";

const GRAD = gradient as unknown as [string, string, string];
const START = { x: 0, y: 0 };
const END = { x: 1, y: 1 };

/* Typography -------------------------------------------------------------- */
type TP = { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number };
function Txt({ children, style, numberOfLines }: TP & { style?: StyleProp<TextStyle> }) {
  return (
    <Text numberOfLines={numberOfLines} style={style}>
      {children}
    </Text>
  );
}
export function Display({ children, style, numberOfLines }: TP) {
  const { colors: c } = useTheme();
  return <Txt numberOfLines={numberOfLines} style={[{ fontFamily: font.headingBold, fontSize: 29, color: c.ink, letterSpacing: -0.4 }, style]}>{children}</Txt>;
}
export function Title({ children, style, numberOfLines }: TP) {
  const { colors: c } = useTheme();
  return <Txt numberOfLines={numberOfLines} style={[{ fontFamily: font.headingBold, fontSize: 22, color: c.ink, letterSpacing: -0.2 }, style]}>{children}</Txt>;
}
export function Heading({ children, style, numberOfLines }: TP) {
  const { colors: c } = useTheme();
  return <Txt numberOfLines={numberOfLines} style={[{ fontFamily: font.heading, fontSize: 16, color: c.ink }, style]}>{children}</Txt>;
}
export function Body({ children, style, numberOfLines }: TP) {
  const { colors: c } = useTheme();
  return <Txt numberOfLines={numberOfLines} style={[{ fontFamily: font.body, fontSize: 14, color: c.ink, lineHeight: 20 }, style]}>{children}</Txt>;
}
export function Muted({ children, style, numberOfLines }: TP) {
  const { colors: c } = useTheme();
  return <Txt numberOfLines={numberOfLines} style={[{ fontFamily: font.body, fontSize: 12.5, color: c.ink2, lineHeight: 18 }, style]}>{children}</Txt>;
}
export function Label({ children, style }: TP) {
  const { colors: c } = useTheme();
  return <Txt style={[{ fontFamily: font.bodySemi, fontSize: 12.5, color: c.ink2 }, style]}>{children}</Txt>;
}
export function SectionLabel({ children }: { children: ReactNode }) {
  const { colors: c } = useTheme();
  return <Text style={{ fontFamily: font.heading, fontSize: 11.5, letterSpacing: 0.7, textTransform: "uppercase", color: c.ink3, marginBottom: 8, marginTop: 4 }}>{children}</Text>;
}

/* Glass + surfaces -------------------------------------------------------- */
export function GlassView({ children, style, intensity = 24, radius: r }: { children?: ReactNode; style?: StyleProp<ViewStyle>; intensity?: number; radius?: number }) {
  const { scheme, colors: c } = useTheme();
  return (
    <BlurView
      intensity={intensity}
      tint={scheme === "dark" ? "dark" : "light"}
      style={[{ backgroundColor: c.card, borderWidth: 1, borderColor: c.cardline, overflow: "hidden" }, r != null ? { borderRadius: r } : null, style]}
    >
      {children}
    </BlurView>
  );
}
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <GlassView radius={radius.card} style={[{ padding: 13 }, style]}>{children}</GlassView>;
}
export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors: c } = useTheme();
  return <View style={[{ height: 1, backgroundColor: c.line }, style]} />;
}

/* Hero (gradient) --------------------------------------------------------- */
export function Hero({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <LinearGradient colors={GRAD} start={START} end={END} style={[{ borderRadius: radius.lg, padding: 18 }, style]}>
      {children}
    </LinearGradient>
  );
}

/* Tag --------------------------------------------------------------------- */
export function Tag({ label, tone = "muted" }: { label: string; tone?: ToneName }) {
  const { colors: c } = useTheme();
  const tn = tones(c)[tone];
  return (
    <View style={{ alignSelf: "flex-start", borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: tn.bg }}>
      <Text style={{ fontFamily: font.bodySemi, fontSize: 10, color: tn.fg }}>{label}</Text>
    </View>
  );
}

/* Stat tile --------------------------------------------------------------- */
export function Tile({ value, label, tone }: { value: string | number; label: string; tone?: ToneName }) {
  const { colors: c } = useTheme();
  const bg = tone ? tones(c)[tone].bg : c.card;
  const fg = tone ? tones(c)[tone].fg : c.ink;
  return (
    <View style={{ flex: 1, borderRadius: 18, padding: 12, backgroundColor: bg, borderWidth: 1, borderColor: c.cardline }}>
      <Text style={{ fontFamily: font.headingBold, fontSize: 19, color: fg }}>{value}</Text>
      <Text style={{ fontFamily: font.bodySemi, fontSize: 10.5, color: c.ink2, marginTop: 3 }}>{label}</Text>
    </View>
  );
}

/* Tinted icon bubble ------------------------------------------------------ */
export function ToneBubble({ icon, tone = "ok", size = 44, iconSize = 21 }: { icon: IconName; tone?: ToneName; size?: number; iconSize?: number }) {
  const { colors: c } = useTheme();
  const tn = tones(c)[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: tn.bg }}>
      <Icon name={icon} color={tn.fg} size={iconSize} />
    </View>
  );
}

/* Buttons ----------------------------------------------------------------- */
type BtnProps = {
  label: string;
  onPress?: () => void;
  variant?: "primary" | "outline" | "ghost" | "danger";
  size?: "md" | "sm";
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
};
export function Button({ label, onPress, variant = "primary", size = "md", loading, disabled, icon, style }: BtnProps) {
  const { colors: c } = useTheme();
  const pad = size === "sm" ? { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 12 } : { paddingVertical: 14, paddingHorizontal: 16, borderRadius: radius.field };
  const fullWidth = size === "md";
  const txtColor = variant === "primary" ? "#fff" : variant === "danger" ? c.danger : c.tintInk;
  const inner = loading ? (
    <ActivityIndicator color={txtColor} />
  ) : (
    <>
      {icon ? <Icon name={icon} color={txtColor} size={size === "sm" ? 15 : 18} /> : null}
      <Text style={{ fontFamily: font.bodySemi, fontSize: size === "sm" ? 11.5 : 13.5, color: txtColor }}>{label}</Text>
    </>
  );
  const rowStyle: ViewStyle = { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 };

  if (variant === "primary") {
    return (
      <Pressable accessibilityRole="button" disabled={disabled || loading} onPress={onPress} style={({ pressed }) => [fullWidth ? { width: "100%" } : null, { opacity: pressed || disabled ? 0.85 : 1 }, style]}>
        <LinearGradient colors={GRAD} start={START} end={END} style={[rowStyle, pad]}>
          {inner}
        </LinearGradient>
      </Pressable>
    );
  }
  const bg = variant === "ghost" ? "transparent" : c.card2;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [rowStyle, pad, fullWidth ? { width: "100%" } : null, { backgroundColor: bg, borderWidth: variant === "ghost" ? 0 : 1, borderColor: c.cardline, opacity: pressed || disabled ? 0.8 : 1 }, style]}
    >
      {inner}
    </Pressable>
  );
}

/* Segmented control ------------------------------------------------------- */
export function Segment<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (k: T) => void }) {
  const { colors: c } = useTheme();
  return (
    <GlassView radius={radius.pill} style={styles.seg}>
      {options.map((o) => (
        <Pressable key={o.key} onPress={() => onChange(o.key)} style={styles.segItem}>
          {value === o.key ? (
            <LinearGradient colors={GRAD} start={START} end={END} style={styles.segOn}>
              <Text style={{ fontFamily: font.bodySemi, fontSize: 12, color: "#fff" }}>{o.label}</Text>
            </LinearGradient>
          ) : (
            <View style={styles.segOff}>
              <Text style={{ fontFamily: font.bodySemi, fontSize: 12, color: c.ink2 }}>{o.label}</Text>
            </View>
          )}
        </Pressable>
      ))}
    </GlassView>
  );
}

const styles = StyleSheet.create({
  seg: { flexDirection: "row", padding: 4, gap: 4 },
  segItem: { flex: 1, borderRadius: radius.pill, overflow: "hidden" },
  segOn: { paddingVertical: 9, alignItems: "center", borderRadius: radius.pill },
  segOff: { paddingVertical: 9, alignItems: "center" },
});
